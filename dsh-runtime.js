'use strict';

const { probe, probeSpawnedTokenUrl } = require('./port-probe.js');
const { setTimeout: sleep } = require('node:timers/promises');
const POLL_INTERVAL_MS = 300;

function spawnWindowsDsh(dshBin, port, env, cwd) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid DSH port');
  if (!dshBin || /["\r\n\0]/.test(dshBin)) throw new Error('无效的 DSH 路径');
  // /s removes the outer pair. Keep a second pair around the shim, and
  // expand the path once with delayed expansion disabled (spaces, &, !).
  const command = `""%PURE_DSH_BIN%" web --no-open --port ${port}"`;
  return require('node:child_process').spawn(process.env.ComSpec || 'cmd.exe',
    ['/d', '/v:off', '/s', '/c', command], {
      cwd, env: { ...env, PURE_DSH_BIN: dshBin },
      windowsVerbatimArguments: true, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe']
    });
}

/** Replace token-bearing URLs before they can reach a diagnostic log. */
function redactTokenUrls(output) {
  return String(output).replace(/https?:\/\/\S+/g, (candidate) => {
    try {
      const parsed = new URL(candidate);
      if (!parsed.searchParams.has('token')) return candidate;
      parsed.searchParams.set('token', 'REDACTED');
      return parsed.toString();
    } catch {
      // A malformed URL cannot reliably contain a parsed token parameter.
      return candidate;
    }
  });
}

/**
 * Forward child output (verbose only) and capture the
 * `dsh web: http://…` URL line — this is how `--port 0` (OS-assigned)
 * instances are discovered. If a future dsh release changes that line, the
 * fixed-port path still works; only OS-assigned discovery degrades, and it
 * degrades to a clear "not ready" timeout rather than a crash.
 */
function pipeChildOutput(child, verbose) {
  let discoveredUrl = null;
  let stdoutDiscoveryTail = '';
  let stdoutVerboseTail = '';
  let stderrVerboseTail = '';
  let stdoutVerboseDropping = false;
  let stderrVerboseDropping = false;
  const MAX_VERBOSE_LINE = 16 * 1024;
  const writeVerbose = (stream, chunk) => {
    if (!verbose) return;
    let pending = stream === 'stdout' ? stdoutVerboseTail : stderrVerboseTail;
    let dropping = stream === 'stdout' ? stdoutVerboseDropping : stderrVerboseDropping;
    pending += chunk;
    while (pending) {
      if (dropping) {
        const newline = pending.indexOf('\n');
        if (newline === -1) { pending = ''; break; }
        pending = pending.slice(newline + 1);
        dropping = false;
        continue;
      }
      const newline = pending.indexOf('\n');
      if (newline === -1) {
        if (pending.length > MAX_VERBOSE_LINE) {
          // Do not emit a prefix: a token URL may span chunks and its value
          // might not have ended yet. Drop this entire physical line instead.
          process[stream].write(`[${stream} verbose line omitted: exceeds ${MAX_VERBOSE_LINE} bytes]\n`);
          pending = '';
          dropping = true;
        }
        break;
      }
      process[stream].write(redactTokenUrls(pending.slice(0, newline + 1)));
      pending = pending.slice(newline + 1);
    }
    if (stream === 'stdout') {
      stdoutVerboseTail = pending;
      stdoutVerboseDropping = dropping;
    } else {
      stderrVerboseTail = pending;
      stderrVerboseDropping = dropping;
    }
  };
  const flushVerbose = (stream) => {
    if (!verbose) return;
    const pending = stream === 'stdout' ? stdoutVerboseTail : stderrVerboseTail;
    const dropping = stream === 'stdout' ? stdoutVerboseDropping : stderrVerboseDropping;
    if (stream === 'stdout') { stdoutVerboseTail = ''; stdoutVerboseDropping = false; }
    else { stderrVerboseTail = ''; stderrVerboseDropping = false; }
    if (!pending || dropping) return;
    process[stream].write(redactTokenUrls(pending));
  };
  const discoverUrls = (completeOutput) => {
    const matches = completeOutput.matchAll(/dsh web:\s*(https?:\/\/\S+)/g);
    for (const match of matches) discoveredUrl = match[1];
  };
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    writeVerbose('stdout', chunk);
    try {
      stdoutDiscoveryTail += chunk;
      const newline = stdoutDiscoveryTail.lastIndexOf('\n');
      if (newline !== -1) {
        discoverUrls(stdoutDiscoveryTail.slice(0, newline + 1));
        stdoutDiscoveryTail = stdoutDiscoveryTail.slice(newline + 1);
      }
      if (stdoutDiscoveryTail.length > 16384) stdoutDiscoveryTail = '';
    } catch {
      /* keep whatever was last discovered; never let parsing crash the shell */
    }
  });
  child.stderr.on('data', (chunk) => {
    writeVerbose('stderr', chunk);
  });
  child.stdout.on('end', () => {
    // EOF terminates the final physical line, so a URL split across chunks
    // remains discoverable without ever treating a partial chunk as complete.
    try { discoverUrls(stdoutDiscoveryTail); } catch { /* keep last URL */ }
    stdoutDiscoveryTail = '';
    flushVerbose('stdout');
  });
  child.stderr.on('end', () => flushVerbose('stderr'));
  return { discoveredUrl: () => discoveredUrl };
}

// ---------------------------------------------------------------------------
// Server readiness
// ---------------------------------------------------------------------------

/**
 * Poll until the harness serves on the fixed (or dsh-reported) URL. Because we
 * just spawned this child ourselves, a plain HTTP 200 is enough to call it
 * ready (assumeHarness) — no dependence on DSH's page markup surviving.
 */
async function waitForServer(fixedUrl, urlProbe, child, timeoutMs, onProgress) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const discovered = urlProbe();
    if (discovered !== null) {
      let discoveredHasToken = false;
      try {
        discoveredHasToken = new URL(discovered).searchParams.has('token');
      } catch {
        // Let the regular probe classify malformed/future stdout as before.
      }
      if (discoveredHasToken && typeof onProgress === 'function') onProgress('authenticating', '正在验证 DSH 认证连接…');
      const status = discoveredHasToken
        ? await probeSpawnedTokenUrl(discovered)
        : await probe(discovered, { assumeHarness: true });
      if (status === 'harness') return discovered;
    }
    if (fixedUrl !== null && (await probe(fixedUrl, { assumeHarness: true })) === 'harness') {
      return fixedUrl;
    }
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`dsh web exited early (code ${String(child.exitCode)})`);
    }
    await sleep(POLL_INTERVAL_MS);
  }
  return null;
}

module.exports = { redactTokenUrls, pipeChildOutput, waitForServer, spawnWindowsDsh };
