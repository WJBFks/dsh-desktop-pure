'use strict';

const { readdirSync } = require('node:fs');
const { join } = require('node:path');
const { spawnSync } = require('node:child_process');

// The opt-in live test needs a separately installed DSH and a graphical session.
const tests = readdirSync(__dirname).filter(name => /^selftest-.*\.js$/.test(name) && !name.endsWith('-live.js')).sort();
const failed = [];
for (const file of tests) {
  const result = spawnSync(process.execPath, [join(__dirname, file)], { stdio: 'inherit', timeout: 60000 });
  if (result.error) console.error(result.error.message);
  if (result.status !== 0) failed.push(file);
}
console.log(`${tests.length - failed.length}/${tests.length} suites passed`);
if (failed.length) {
  console.error('Failed suites:', failed.join(', '));
  process.exitCode = 1;
}
