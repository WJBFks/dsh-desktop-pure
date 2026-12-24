'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { EventEmitter } = require('node:events');
const vm = require('node:vm');
const { parseSsh, readSshAliases, inspectDsh, resolveDshPort, openTunnel, allocateSshPort, selectSshPort, initializeSshPorts } = require('../ssh-tunnel.js');

const ssh = { host: 'lab', user: 'demo', port: 2222, remotePort: 3080 };
const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
function extract(name) {
  const start = main.indexOf('function ' + name + '(');
  assert.notEqual(start, -1);
  return main.slice(start, main.indexOf('\n}', start) + 2);
}

async function run() {
  for (const invalid of [
    { host: '-oProxyCommand=test' }, { host: 'lab;cmd' }, { user: 'user\nflag' },
    { port: '22 -v' }, { remotePort: 0 }, { remotePort: 65536 }
  ]) assert.equal(parseSsh({ ...ssh, ...invalid }).ok, false);
  assert.deepEqual(parseSsh({ host: '::1', remotePort: '3080' }).ssh,
    { host: '::1', user: '', port: null, remotePort: 3080 });
  const auto = parseSsh({ ...ssh, remotePort: '' }).ssh;
  assert.equal(auto.remotePort, null);
  assert.deepEqual(parseSsh(auto).ssh, auto);
  const report = await inspectDsh(auto, new AbortController().signal, (_bin, args, options) => {
    assert.equal(options.shell, false);
    assert.deepEqual(args.slice(-2), ['lab', 'sh -s']);
    assert.ok(args.includes('ClearAllForwardings=yes') && !args.includes('-L'));
    const child = Object.assign(new EventEmitter(), {
      stdin: new EventEmitter(), stdout: new EventEmitter(), stderr: new EventEmitter()
    });
    child.stdin.end = script => {
      assert.ok(script.includes('PURE_DSH_V1') && !script.includes('\r'));
      child.stdout.emit('data', 'welcome\nPURE_DSH_V1 yes running 41413 41413\n');
      child.emit('close', 0);
    };
    return child;
  });
  assert.deepEqual(report, { installed: true, state: 'running', ports: [41413] });
  assert.equal(resolveDshPort(auto, report), 41413);
  assert.equal(resolveDshPort(ssh, report), 3080);
  assert.equal(resolveDshPort(ssh, null), 3080);
  assert.equal(resolveDshPort(auto, null), 3080);
  assert.throws(() => resolveDshPort(auto, { ...report, ports: [9999, 10000] }), /多个/);
  assert.equal(resolveDshPort(auto, { ...report, state: 'unseen', ports: [] }), 3080);
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pure-aliases-'));
  const file = path.join(home, '.ssh', 'config');
  try {
    assert.deepEqual(await readSshAliases(home, null), []);
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, [
      'Host lab lab2 # comment', ' HostName test.example', ' User "demo"', ' Port=2202',
      ' HostName ignored.test', ' IdentityFile private', 'Host dev-* !dev-x', ' User engineer',
      'Host dev-a dev-x', 'HOST=LAB', 'Host "build"', ' HostName %h.internal',
      'Match exec ignored', ' Port 999', 'Host *', ' User fallback', ' Port 22'
    ].join('\r\n'));
    assert.deepEqual(await readSshAliases(home, null), [
      { alias: 'lab', host: 'test.example', user: 'demo', port: 2202 },
      { alias: 'lab2', host: 'test.example', user: 'demo', port: 2202 },
      { alias: 'dev-a', host: 'dev-a', user: 'engineer', port: 22 },
      { alias: 'dev-x', host: 'dev-x', user: 'fallback', port: 22 },
      { alias: 'build', host: 'build.internal', user: 'fallback', port: 22 }
    ]);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }

  // Stand in for the local OpenSSH listener. No SSH config or network outside
  // this test's temporary directory and loopback address is used.
  const controller = new AbortController();
  let exited = false;
  const endpoints = [{ ssh }, { ssh, sshLocalPort: 51230 }, { ssh, sshLocalPort: 51230 }, { port: 51233 }];
  assert.equal(await initializeSshPorts(endpoints, port => port !== 51231), true);
  assert.deepEqual(endpoints.slice(0, 3).map(ep => ep.sshLocalPort), [51232, 51230, 51234]);
  assert.equal(await initializeSshPorts(endpoints.reverse(), () => false), false);
  const autoEp = { ssh, sshLocalPort: 51235 };
  const manualEp = { ssh, sshLocalPort: 4010, sshLocalPortManual: true };
  const records = [autoEp, manualEp, { port: 3080 }, { url: 'http://localhost:51230/' }];
  assert.equal(await initializeSshPorts(records, () => true), false);
  assert.equal((await selectSshPort(records, autoEp, null)).sshLocalPort, 51235);
  assert.equal((await selectSshPort(records, manualEp, null, () => true)).sshLocalPort, 51231);
  for (const invalid of [0, -1, 65536, 3003.2, '51233', 3080, 4010, 51235, 51230]) {
    assert.equal((await selectSshPort(records, null, invalid, () => true)).ok, false);
  }
  assert.deepEqual(await selectSshPort(records, autoEp, 12021, () => true),
    { ok: true, sshLocalPort: 12021, sshLocalPortManual: true });
  assert.equal((await selectSshPort(records, manualEp, 4010, () => false)).ok, false);
  Object.assign(manualEp, { _sshController: {}, url: 'http://127.0.0.1:4010/' });
  assert.equal((await selectSshPort(records, manualEp, 4010, () => false)).ok, true);
  const localPort = await allocateSshPort([]);
  const url = await openTunnel({ ...ssh, localPort }, () => { exited = true; }, controller.signal, (_bin, args, options) => {
    assert.equal(options.shell, false);
    assert.equal(args.at(-1), 'lab');
    assert.equal(args[args.indexOf('-p') + 1], '2222');
    assert.equal(args[args.indexOf('-l') + 1], 'demo');
    assert.ok(args.includes('StrictHostKeyChecking=yes') && args.includes('BatchMode=yes') && args.includes('-N'));
    const forward = args[args.indexOf('-L') + 1];
    assert.equal(Number(forward.split(':')[1]), localPort);
    assert.match(forward, /^127\.0\.0\.1:\d+:127\.0\.0\.1:3080$/);
    const child = Object.assign(new EventEmitter(), { stderr: new EventEmitter(), exitCode: null });
    const server = net.createServer(socket => socket.end());
    server.listen(Number(forward.split(':')[1]), '127.0.0.1', () => child.emit('spawn'));
    options.signal.addEventListener('abort', () => { server.close(); child.emit('close'); });
    return child;
  });
  assert.equal((await selectSshPort([], null, localPort)).ok, false);
  await assert.rejects(openTunnel({ ...ssh, localPort }, () => {}, controller.signal, () => assert.fail('busy port')), /已被占用/);
  controller.abort();
  assert.ok(exited);
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/$/);

  let disk;
  const ep = { id: 'ep-one', sshLocalPort: localPort, name: 'Lab', kind: 'custom', url, ssh, token: 'fixture', status: 'online' };
  const appState = { endpoints: [ep], views: {}, cfg: {} };
  const ctx = vm.createContext({
    randomUUID: require('node:crypto').randomUUID,
    createSshAuth: require('../ssh-auth.js').createSshAuth,
    appState, parseSsh, resolveDshPort, AbortController, URL, DEFAULT_PORT: 3080, endpointsFile: () => 'fixture',
    fs: { writeFileSync: (_name, data) => { disk = data; }, renameSync() {} },
    loadEndpointsFile: () => JSON.parse(disk), encryptCustomToken: () => 'encrypted', decryptCustomToken: () => 'fixture',
    pushPureInfo() {}, setStatus() {}, customTokenStorageAvailable: () => true
  });
  vm.runInContext(['persistEndpoints', 'loadCustomEndpoints', 'customRuntimeUrl', 'editCustomEndpoint',
    'sameCustomTarget', 'closeSshTunnel', 'ensureSshTunnel', 'getEndpoint'].map(extract).join('\n'), ctx);
  assert.equal(ctx.persistEndpoints(), true);
  assert.doesNotMatch(disk, /fixture|127\.0\.0\.1/);
  const loaded = ctx.loadCustomEndpoints()[0];
  assert.deepEqual(loaded.ssh, ssh);
  assert.equal(loaded.id, ep.id);
  assert.equal(loaded.sshLocalPort, localPort);
  assert.equal(loaded.needsIdMigration, false);
  const saved = JSON.parse(disk).custom[0];
  disk = JSON.stringify({ custom: [{ name: 'Old', ssh }, saved, saved] });
  const migrated = ctx.loadCustomEndpoints();
  assert.equal(new Set(migrated.map(item => item.id)).size, 3);
  assert.equal(migrated[1].id, ep.id);
  assert.equal(migrated[0].needsIdMigration, true);
  assert.equal(migrated[2].needsIdMigration, true);
  await initializeSshPorts(migrated, () => true);
  assert.equal(migrated[1].sshLocalPort, localPort);
  assert.equal(new Set(migrated.map(item => item.sshLocalPort)).size, 3);
  appState.endpoints = migrated;
  assert.equal(ctx.persistEndpoints(), true);
  assert.deepEqual(ctx.loadCustomEndpoints().map(item => [item.id, item.sshLocalPort]),
    migrated.map(item => [item.id, item.sshLocalPort]));
  const testEp = { ...ep };
  appState.endpoints = [testEp];
  const override = await selectSshPort([testEp], testEp, 4010, () => true);
  assert.equal(ctx.editCustomEndpoint(testEp, { ssh }, override).ok, true);
  const [restored] = ctx.loadCustomEndpoints();
  assert.equal(restored.sshLocalPort, 4010);
  assert.equal(restored.sshLocalPortManual, true);
  assert.equal(restored.token, 'fixture');
  const reset = await selectSshPort([restored], restored, null, () => true);
  assert.equal(ctx.editCustomEndpoint(appState.endpoints[0], { ssh }, reset).ok, true);
  assert.equal(ctx.loadCustomEndpoints()[0].sshLocalPortManual, false);
  assert.equal(ctx.loadCustomEndpoints()[0].sshLocalPort, 51230);
  appState.endpoints = [ep];
  assert.equal(ctx.customRuntimeUrl(loaded), null, 'never open a stale forwarded port');
  assert.equal(ctx.editCustomEndpoint(ep, { ssh: { ...ssh, host: 'other' } }).ok, false);
  assert.equal(ctx.editCustomEndpoint(ep, { ssh: { ...ssh, host: 'other' }, token: '' }).ok, true);
  const current = appState.endpoints[0];
  let count = 0;
  let signal;
  current.ssh.remotePort = null;
  let checks = 0;
  ctx.inspectDsh = async () => { checks++; return report; };
  ctx.probeWithGrace = async (address, options) => {
    assert.equal(address, url);
    assert.ok(options.noRedirect);
    return 'harness';
  };
  ctx.openTunnel = async (config, _exit, abort) => {
    assert.equal(config.localPort, localPort);
    assert.equal(config.remotePort, 41413);
    count++; signal = abort; return url;
  };
  await Promise.all([ctx.ensureSshTunnel(current), ctx.ensureSshTunnel(current)]);
  assert.equal(checks, 1);
  assert.equal(count, 1);
  assert.equal(current.ssh.remotePort, null);
  assert.equal(current.sshReport.ports[0], 41413);
  assert.equal(ctx.persistEndpoints(), true);
  assert.doesNotMatch(disk, /41413|sshReport/);
  assert.equal(ctx.customRuntimeUrl(current), url);
  ctx.closeSshTunnel(current);
  assert.ok(signal.aborted);
  assert.equal(ctx.customRuntimeUrl(current), null);
  ctx.inspectDsh = async () => ({ installed: true, state: 'unseen', ports: [] });
  ctx.openTunnel = async (config, _exit, abort) => {
    assert.equal(config.remotePort, 3080);
    signal = abort;
    return url;
  };
  ctx.probeWithGrace = async () => 'auth_required';
  await ctx.ensureSshTunnel(current);
  assert.equal(current.url, url, 'leave the verified tunnel open for login');
  assert.ok(!signal.aborted);
  assert.equal(current.sshReport.state, 'running');
  assert.equal(current.sshReport.ports[0], 3080);
  ctx.closeSshTunnel(current);
  assert.ok(signal.aborted);
  current.token = 'fixture';
  ctx.probeWithGrace = async address => {
    assert.equal(address, url, 'bare probe excludes the saved token');
    return 'busy';
  };
  await assert.rejects(ctx.ensureSshTunnel(current), /未能通过 SSH 确认/);
  assert.equal(current.url, null);
  assert.equal(current.sshReport.state, 'unseen');
  assert.ok(signal.aborted);
  console.log('SSH alias, validation, tunnel lifecycle and persistence tests passed');
}

run().catch(err => { console.error(err); process.exitCode = 1; });
