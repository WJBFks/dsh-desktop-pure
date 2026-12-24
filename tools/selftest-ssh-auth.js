'use strict';

const assert = require('node:assert/strict');
const { promisify } = require('node:util');
const exec = promisify(require('node:child_process').execFile);
const { createSshAuth } = require('../ssh-auth');

// Exercise the actual helper and local pipe with dummy responses. No SSH server.
async function run() {
  const controller = new AbortController();
  const requests = [];
  const fixture = 'test-密 码-&%$!';
  const auth = createSshAuth(controller, async (message, retry) => {
    requests.push(retry);
    return message === 'Cancel' ? null : fixture + requests.length;
  });
  const ask = (env, message = "demo@fixture's password: ") =>
    exec(env.SSH_ASKPASS, [message], { env, windowsHide: true, timeout: 5000 });
  try {
    const first = await auth.environment();
    assert.equal(first.SSH_ASKPASS_REQUIRE, 'force');
    assert.equal((await ask(first)).stdout.trimEnd(), fixture + '1');
    assert.equal((await ask(first)).stdout.trimEnd(), fixture + '2');
    const second = await auth.environment();
    assert.notEqual(first.PURE_ASKPASS_TICKET, second.PURE_ASKPASS_TICKET);
    assert.ok(!JSON.stringify(second).includes(fixture));
    await assert.rejects(ask(first));
    assert.equal((await ask(second)).stdout.trimEnd(), fixture + '2');
    assert.equal((await ask(second, "other@fixture's password: ")).stdout.trimEnd(), fixture + '3');
    assert.deepEqual(requests, [false, true, false]);
    await assert.rejects(ask(second, 'Cancel'));
    assert.ok(controller.signal.aborted);
  } finally {
    auth.dispose();
  }
  console.log('SSH password prompt, retry, one-connection reuse and cancellation passed');
}

run().catch(error => { console.error(error); process.exitCode = 1; });
