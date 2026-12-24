'use strict';

const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

function validHost(host) {
  return host.length <= 255 && (net.isIP(host) || /^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u.test(host));
}

function portNumber(value) {
  return /^\d{1,5}$/.test(String(value)) && Number(value) > 0 && Number(value) <= 65535 ? Number(value) : null;
}

function parseSsh(value, token) {
  const host = typeof value?.host === 'string' ? value.host.trim() : '';
  const user = typeof value?.user === 'string' ? value.user.trim() : '';
  const port = value?.port == null || value.port === '' ? null : portNumber(value.port);
  const autoPort = value?.remotePort == null || value.remotePort === '';
  const remotePort = autoPort ? null : portNumber(value.remotePort);
  if (!validHost(host)) return { ok: false, error: '请填写 SSH 主机名、IP 或配置别名。' };
  if (user && !/^[\p{L}\p{N}_][\p{L}\p{N}_.@\\-]{0,127}$/u.test(user)) {
    return { ok: false, error: 'SSH 用户名格式不正确。' };
  }
  if ((!autoPort && !remotePort) || (!port && value.port != null && value.port !== '')) {
    return { ok: false, error: '端口应为 1 到 65535 之间的整数。' };
  }
  if (token != null && (typeof token !== 'string' || token.length > 4096 || /\s/.test(token))) {
    return { ok: false, error: 'Token 不能含空白且最长 4096 个字符。' };
  }
  return { ok: true, ssh: { host, user, port, remotePort }, url: null, token: token || null };
}

// Read display fields only. Never evaluate Match exec, expand shell commands
// or send private key paths and other configuration to the renderer.
function parseProfiles(configs, defaultUser) {
  const aliases = new Map();
  const blocks = [];
  for (const config of configs) {
    let block = { patterns: ['*'] };
    blocks.push(block);
    for (const line of config.split(/\r?\n/)) {
      const match = /^\s*(Host|Match|HostName|User|Port)(?:\s*=\s*|\s+)([^#]+)/i.exec(line);
      if (!match) continue;
      const key = match[1].toLowerCase();
      const value = match[2].trim();
      if (key === 'match') {
        block = null;
      } else if (key === 'host') {
        const patterns = value.split(/\s+/).map(s => s.replace(/^"([^"]+)"$/, '$1'));
        block = { patterns };
        blocks.push(block);
        for (const alias of patterns) {
          if (validHost(alias) && !aliases.has(alias.toLowerCase())) aliases.set(alias.toLowerCase(), alias);
        }
      } else if (block && !block[key]) {
        block[key] = value.replace(/^"([^"]+)"$/, '$1');
      }
    }
  }
  return [...aliases.values()].map(alias => {
    let host, user, port;
    for (const block of blocks) {
      let matched = false;
      for (const pattern of block.patterns) {
        const negative = pattern.startsWith('!');
        const glob = negative ? pattern.slice(1) : pattern;
        if (!/^[\p{L}\p{N}_.:*?-]+$/u.test(glob)) continue;
        if (!path.posix.matchesGlob(alias.toLowerCase(), glob.toLowerCase())) continue;
        matched = !negative;
        if (negative) break;
      }
      if (!matched) continue;
      // OpenSSH keeps the first value obtained for each option.
      host ||= block.hostname;
      user ||= block.user;
      port ||= block.port;
    }
    host = (host || alias).replaceAll('%h', alias);
    return { alias, host: validHost(host) ? host : alias, user: user || defaultUser, port: portNumber(port) || 22 };
  });
}

async function readSshAliases(home = os.homedir(), system = process.env.ProgramData) {
  const files = [path.join(home, '.ssh', 'config')];
  if (process.platform === 'win32' && system) files.push(path.join(system, 'ssh', 'ssh_config'));
  const configs = [];
  for (const file of files) {
    try {
      const stat = await fs.stat(file);
      if (stat.isFile() && stat.size <= 1024 * 1024) configs.push(await fs.readFile(file, 'utf8'));
    } catch { /* Missing config: manual entry remains available. */ }
  }
  return parseProfiles(configs, os.userInfo().username);
}

const executable = process.platform === 'win32'
  ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'OpenSSH', 'ssh.exe') : 'ssh';

function sshArgs(ssh, localPort, auth) {
  const args = [
    '-T', '-S', 'none', '-o', auth ? 'BatchMode=no' : 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes',
    '-o', 'StrictHostKeyChecking=yes', '-o', 'ConnectTimeout=12',
    '-o', 'PermitLocalCommand=no', '-o', 'ForwardAgent=no', '-o', 'ServerAliveInterval=30'
  ];
  if (localPort) args.push('-N', '-L', '127.0.0.1:' + localPort + ':127.0.0.1:' + ssh.remotePort);
  else args.push('-o', 'ClearAllForwardings=yes');
  if (ssh.port) args.push('-p', String(ssh.port));
  if (ssh.user) args.push('-l', ssh.user);
  args.push(ssh.host);
  return args;
}

function sshError(message) {
  if (/host key verification failed|host identification has changed/i.test(message)) {
    return '主机密钥尚未验证或已更改，请先在终端核实 SSH 主机身份。';
  }
  if (/permission denied|authentication failed/i.test(message)) {
    return 'SSH 认证失败，请检查用户名、密码或密钥。';
  }
  return null;
}

// Only accept the script's small, typed status record, never banners or diagnostics.
function parseDshStatus(output) {
  const match = /^PURE_DSH_V1 (yes|missing) (running|unseen|unknown)((?: \d{1,5})*)\r?$/m.exec(output);
  if (!match) return null;
  const ports = [...new Set(match[3].trim().split(' ').filter(Boolean).map(portNumber))];
  if (ports.includes(null) || ports.length > 64 || (ports.length && match[2] !== 'running')) return null;
  return { installed: match[1] === 'yes', state: match[2], ports: ports.sort((a, b) => a - b) };
}

function deadline(auth, ms, expire) {
  if (auth) return auth.deadline(ms, expire);
  const timer = setTimeout(expire, ms);
  return () => clearTimeout(timer);
}

async function runStatusScript(ssh, windows, signal, launch, auth) {
  const file = windows ? 'ssh-dsh-status.ps1' : 'ssh-dsh-status.sh';
  const script = await fs.readFile(path.join(__dirname, file), 'utf8');
  const command = windows ? 'powershell.exe -NoProfile -NonInteractive -Command -' : 'sh -s';
  const env = await auth?.environment();
  signal.throwIfAborted();
  const child = launch(executable, [...sshArgs(ssh, null, auth), command], {
    env,
    windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'], signal
  });
  return new Promise((resolve, reject) => {
    let output = '';
    let error = '';
    const stopTimer = deadline(auth, 20000, () => {
      if (ssh.remotePort) resolve({ installed: null, state: 'unknown', ports: [] });
      else reject(new Error('SSH 检测超时，请检查网络或手动设置 DSH 端口。'));
      child.kill();
    });
    child.stdout.on('data', data => { output = (output + data).slice(-4096); });
    child.stderr.on('data', data => { error = sshError(String(data)) || error; });
    child.once('error', err => {
      stopTimer();
      reject(new Error(err.code === 'ENOENT' ? '未找到系统 OpenSSH 客户端。' : 'SSH 检测已中断。'));
    });
    child.once('close', code => {
      stopTimer();
      if (signal.aborted || (code === 255 && (error || !ssh.remotePort))) {
        reject(new Error(error || 'SSH 连接失败，请检查主机、端口和系统 SSH 配置。'));
      } else {
        // Some accounts permit forwarding but disallow command sessions.
        if (code === 255) resolve({ installed: null, state: 'unknown', ports: [] });
        else resolve(code === 0 ? parseDshStatus(output) : null);
      }
    });
    child.stdin.on('error', () => {}); // A restricted shell may close stdin immediately.
    child.stdin.end(script.replace(/\r\n/g, '\n') + '\n\n');
  });
}

async function inspectDsh(config, signal, launch = spawn, auth) {
  const parsed = parseSsh(config);
  if (!parsed.ok) throw new Error(parsed.error);
  const status = await runStatusScript(parsed.ssh, false, signal, launch, auth);
  return status || runStatusScript(parsed.ssh, true, signal, launch, auth);
}

function resolveDshPort(ssh, status) {
  if (ssh.remotePort) return ssh.remotePort;
  if (status?.ports.length === 1) return status.ports[0];
  if (status?.ports.length > 1) throw new Error('发现多个监听端口，请编辑连接并指定 DSH 端口。');
  // Process visibility depends on the remote account and launcher. This
  // fallback is only a candidate until the bare HTTP response identifies DSH.
  return 3080;
}

const FIRST_FORWARD_PORT = 51230;

function validForwardPort(port) {
  return Number.isInteger(port) && port >= 1 && port <= 65535;
}

// Test an exclusive loopback bind, including Windows excluded port ranges.
// Never send HTTP or credentials to a process already using the address.
function canBindForwardPort(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', err => {
      if (err.code === 'EADDRINUSE' || err.code === 'EACCES') resolve(false);
      else reject(err);
    });
    server.listen({ port, host: '127.0.0.1', exclusive: true }, () => server.close(() => resolve(true)));
  });
}

function reservedPorts(endpoints) {
  const reserved = new Set();
  for (const ep of endpoints) {
    if (ep.ssh) {
      if (validForwardPort(ep.sshLocalPort)) reserved.add(ep.sshLocalPort);
      continue;
    }
    if (ep.port) reserved.add(ep.port);
    const address = ep.urlOverride || ep.url;
    if (!address) continue;
    try {
      const url = new URL(address);
      if (['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) reserved.add(Number(url.port));
    } catch { /* Not a local endpoint URL. */ }
  }
  return reserved;
}

async function allocateSshPort(endpoints, available = canBindForwardPort) {
  const reserved = reservedPorts(endpoints);
  for (let port = FIRST_FORWARD_PORT; port <= 65535; port++) {
    if (!reserved.has(port) && await available(port) && !reservedPorts(endpoints).has(port)) return port;
  }
  throw new Error('没有可用的 SSH 本地转发端口（51230–65535）。');
}

// An omitted override preserves existing settings. Null explicitly returns to auto.
async function selectSshPort(endpoints, current, requested, available = canBindForwardPort) {
  const previous = current?.sshLocalPort;
  if (requested === undefined && current?.sshLocalPortManual) requested = previous;
  const manual = requested != null;
  if (manual && !validForwardPort(requested)) {
    return { ok: false, error: '本地转发端口必须是 1 到 65535 之间的整数。' };
  }
  if (!manual && !current?.sshLocalPortManual && validForwardPort(previous)) {
    return { ok: true, sshLocalPort: previous, sshLocalPortManual: false };
  }
  const others = endpoints.filter(ep => ep !== current);
  const canUse = port => (port === previous && !!current?._sshController && !!current.url) || available(port);
  try {
    const port = manual ? requested : await allocateSshPort(others, canUse);
    if (manual && !await canUse(port)) {
      return { ok: false, error: '本地转发端口 ' + port + ' 已被占用或不可用，请更换端口。' };
    }
    if (reservedPorts(endpoints.filter(ep => ep !== current)).has(port)) {
      return { ok: false, error: '端口 ' + port + ' 已分配给其他连接，请更换端口。' };
    }
    return { ok: true, sshLocalPort: port, sshLocalPortManual: manual };
  } catch {
    return { ok: false, error: '无法分配 SSH 本地转发端口。' };
  }
}

async function initializeSshPorts(endpoints, available = canBindForwardPort) {
  // Preserve existing assignments first, even if an older record without
  // a port precedes them, or an assigned port is temporarily occupied.
  const assigned = new Set();
  const missing = [];
  for (const ep of endpoints) {
    if (!ep.ssh) continue;
    const inRange = ep.sshLocalPortManual || ep.sshLocalPort >= FIRST_FORWARD_PORT;
    if (validForwardPort(ep.sshLocalPort) && inRange && !assigned.has(ep.sshLocalPort)) {
      assigned.add(ep.sshLocalPort);
    } else {
      ep.sshLocalPort = null;
      ep.sshLocalPortManual = false;
      missing.push(ep);
    }
  }
  for (const ep of missing) ep.sshLocalPort = await allocateSshPort(endpoints, available);
  return missing.length > 0;
}

// The tunnel belongs to this app. Never pass credentials to a command line,
// run a remote command or expose the forwarded socket on the LAN.
async function openTunnel(config, onExit, signal, launch = spawn, auth) {
  const parsed = parseSsh(config);
  if (!parsed.ok) throw new Error(parsed.error);
  if (!parsed.ssh.remotePort) throw new Error('尚未确定远端 DSH Web 端口。');
  const port = config.localPort;
  if (!validForwardPort(port)) throw new Error('此连接尚未分配 SSH 本地转发端口。');
  if (!await canBindForwardPort(port)) {
    throw new Error('本地转发端口 ' + port + ' 已被占用或不可用。请释放该端口后重试。');
  }
  const env = await auth?.environment();
  signal.throwIfAborted();
  const child = launch(executable, sshArgs(parsed.ssh, port, auth), {
    env,
    windowsHide: true, shell: false, stdio: ['ignore', 'ignore', 'pipe'], signal
  });
  let error = 'SSH 连接失败，请检查主机、端口和系统 SSH 配置。';
  child.stderr.on('data', data => {
    error = /cannot listen to port|address already in use|could not request local forwarding/i.test(String(data))
      ? '无法绑定本地转发端口 ' + port + '，请检查端口占用。' : sshError(String(data)) || error;
  });
  return new Promise((resolve, reject) => {
    let ready = false;
    let finished = false;
    let retry;
    const stopTimer = deadline(auth, 16000, () => {
      child.kill();
      finish('SSH 连接超时，请检查地址和网络。');
    });
    function finish(reason) {
      if (finished) return;
      finished = true;
      stopTimer();
      clearTimeout(retry);
      if (ready) onExit();
      else reject(new Error(reason));
    }
    child.once('error', err => finish(err.code === 'ENOENT' ? '未找到系统 OpenSSH 客户端。' : error));
    child.once('close', () => finish(error));
    function check() {
      if (finished) return;
      const socket = net.connect(port, '127.0.0.1');
      socket.once('error', () => { if (!finished) retry = setTimeout(check, 150); });
      socket.once('connect', () => {
        socket.destroy();
        if (finished || child.exitCode !== null || signal.aborted) return;
        stopTimer();
        ready = true;
        resolve(`http://127.0.0.1:${port}/`);
      });
    }
    child.once('spawn', check);
  });
}

module.exports = { parseSsh, readSshAliases, inspectDsh, resolveDshPort, openTunnel, allocateSshPort, selectSshPort, initializeSshPorts };
