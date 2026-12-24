'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');

// One broker per explicit connection, shared by discovery and forwarding.
// Only a helper launched for the current SSH command knows its random ticket.
function createSshAuth(controller, prompt) {
  const { signal } = controller;
  const windows = process.platform === 'win32';
  const sockets = new Set();
  const answers = new Map();
  const seen = new Set();
  let pipe, helper, directory, ticket, server;
  let waiting = false;
  let disposed = false;
  let resumeTimer;

  async function answer(socket, request) {
    const [key, encoded] = request.split(' ');
    if (disposed || waiting || !ticket || key !== ticket || !encoded) return socket.destroy();
    const message = Buffer.from(encoded, 'base64').toString('utf8').trim();
    if (!message || /[\r\n\0]/.test(message) || message.length > 512) return socket.destroy();
    // Only reuse OpenSSH's specific account password prompt across commands.
    // A second request in the same command means the first answer was rejected.
    const reusable = /^[^\s@]+@[^\s]+'s password:$/i.test(message);
    const retry = seen.has(message);
    seen.add(message);
    if (reusable && !retry && answers.has(message)) return socket.end(answers.get(message) + '\n');
    waiting = true;
    let value;
    try {
      value = await prompt(message, retry, signal);
    } finally {
      waiting = false;
      if (resumeTimer) resumeTimer();
    }
    if (disposed || signal.aborted || ticket !== key) return socket.destroy();
    if (!value || /[\r\n\0]/.test(value)) {
      controller.abort();
      return socket.destroy();
    }
    if (reusable) answers.set(message, value);
    socket.end(value + '\n');
  }

  async function prepare() {
    if (windows) {
      helper = process.resourcesPath && __dirname.endsWith('app.asar')
        ? path.join(process.resourcesPath, 'pure-askpass.exe')
        : require('./tools/build-askpass.js').buildAskpass();
      pipe = 'pure-ssh-' + crypto.randomUUID();
    } else {
      directory = await fs.mkdtemp(path.join(os.tmpdir(), 'pure-ssh-'));
      helper = path.join(directory, 'askpass');
      await fs.writeFile(helper, (await fs.readFile(path.join(__dirname, 'ssh-askpass.sh'), 'utf8')).replace(/\r\n/g, '\n'), { mode: 0o700 });
      pipe = path.join(directory, 'socket');
    }
    signal.throwIfAborted();
    server = net.createServer(socket => {
      sockets.add(socket);
      socket.once('close', () => sockets.delete(socket));
      socket.on('error', () => socket.destroy());
      socket.setTimeout(5000, () => socket.destroy());
      let data = '';
      socket.on('data', function read(chunk) {
        data += chunk;
        if (data.length > 4096) return socket.destroy();
        if (!data.includes('\n')) return;
        socket.off('data', read);
        socket.setTimeout(0);
        answer(socket, data.trim()).catch(() => { socket.destroy(); controller.abort(); });
      });
    });
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(windows ? '\\\\.\\pipe\\' + pipe : pipe, resolve);
    });
  }

  return {
    async environment() {
      if (!server) await prepare();
      signal.throwIfAborted();
      seen.clear();
      ticket = crypto.randomBytes(32).toString('hex');
      return {
        ...process.env, SSH_ASKPASS: helper, SSH_ASKPASS_REQUIRE: 'force',
        PURE_ASKPASS_PIPE: pipe, PURE_ASKPASS_TICKET: ticket,
        ...(!windows && { PURE_ASKPASS_NODE: process.execPath, DISPLAY: process.env.DISPLAY || ':0' })
      };
    },
    // Do not count time spent waiting for user input as a network timeout.
    deadline(ms, expire) {
      let timer;
      resumeTimer = () => {
        clearTimeout(timer);
        timer = setTimeout(() => { if (!waiting) expire(); }, ms);
      };
      resumeTimer();
      return () => { clearTimeout(timer); resumeTimer = null; };
    },
    dispose() {
      disposed = true;
      if (waiting) controller.abort();
      ticket = null;
      answers.clear();
      for (const socket of sockets) socket.destroy();
      if (server) server.close();
      if (directory) fs.rm(directory, { recursive: true, force: true }).catch(() => {});
    }
  };
}

module.exports = { createSshAuth };
