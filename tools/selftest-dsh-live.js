'use strict';

// npm run test:compat [-- /path/to/node_modules/@deepseek-ai/dsh ...]
// No package installation, personal profile, fixed ports or model calls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { once } = require('node:events');
const { spawn, execFileSync } = require('node:child_process');
const { supportsDshNode } = require('../dsh-node.js');
const { pipeChildOutput, waitForServer, redactTokenUrls, spawnWindowsDsh } = require('../dsh-runtime.js');
const { probe, probeSpawnedTokenUrl } = require('../port-probe.js');

function globalPackage() {
  const root = execFileSync(process.execPath, [process.env.npm_execpath, 'root', '-g'], { encoding: 'utf8' });
  return path.join(root.trim(), '@deepseek-ai', 'dsh');
}

async function run(dir, globalInstall) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  assert.equal(pkg.name, '@deepseek-ai/dsh');
  assert.ok(supportsDshNode(process.version, pkg.version), 'Unsupported Node ' + process.version + ' for DSH ' + pkg.version);
  const electron = require('electron');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'pure-compat-'));
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (/^(DSH_|DEEPSEEK_|ELECTRON_RUN_AS_NODE|NODE_OPTIONS|.*_API_KEY$)/i.test(key)) delete env[key];
  }
  Object.assign(env, { DSH_HOME: path.join(temp, '.dsh'), HOME: temp, USERPROFILE: temp,
    XDG_CONFIG_HOME: temp, XDG_DATA_HOME: temp, PURE_TEST_DATA: temp });
  const options = { cwd: temp, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] };
  const shim = process.platform === 'win32' && globalInstall;
  const child = shim
    ? spawnWindowsDsh(path.resolve(dir, '../../..', 'dsh.cmd'), 0, env, temp)
    : spawn(process.execPath, [path.join(dir, pkg.bin.dsh), 'web', '--no-open', '--port', '0'], options);
  const stopped = once(child, 'close');
  try {
    const output = pipeChildOutput(child, false);
    const url = await waitForServer(null, output.discoveredUrl, child, 90000);
    assert.ok(url, 'No login URL received');
    const login = new URL(url);
    assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(login.hostname) && login.port);
    const token = login.searchParams.get('token');
    assert.ok(token && !redactTokenUrls(url).includes(token), 'Login URL redaction failed');
    assert.equal(await probe(login.origin), 'auth_required');
    if (/^0\.3\./.test(pkg.version)) assert.equal(await probe(login.origin, { allowLoginPage: true }), 'harness');
    assert.equal(await probeSpawnedTokenUrl(url), 'harness');
    login.searchParams.set('token', 'invalid-fixture');
    assert.equal(await probeSpawnedTokenUrl(login.href), 'auth_required');

    // Keep the real token out of argv, files and diagnostic output.
    const ui = spawn(electron, [path.join(__dirname, 'smoke-electron.js')], {
      ...options, stdio: ['ignore', 'pipe', 'pipe'], env: { ...env, PURE_TEST_LOGIN: url }, timeout: 45000
    });
    let report = '';
    ui.stdout.on('data', chunk => { report += chunk; });
    ui.stderr.resume();
    const [code] = await once(ui, 'close');
    if (code !== 0) console.error(report.split(/\r?\n/).filter(line => line.startsWith('PURE_SMOKE')).join('\n'));
    const phase = report.match(/PURE_SMOKE [\w.-]+/g)?.at(-1);
    assert.ok(code === 0 && phase === 'PURE_SMOKE ready', 'Electron failed at ' + (phase || 'launch'));
    console.log('PASS DSH ' + pkg.version + ' / Node ' + process.version + ' / Electron ' + require('../package.json').devDependencies.electron);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      if (shim) execFileSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      else child.kill();
    }
    await stopped;
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  }
}

async function main() {
  const dirs = process.argv.slice(2);
  if (!dirs.length) return run(globalPackage(), true);
  for (const dir of dirs) await run(path.resolve(dir), false);
}

main().catch(err => { console.error(redactTokenUrls(err.message)); process.exitCode = 1; });
