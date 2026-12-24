'use strict';

const assert = require('node:assert/strict');
const { supportsDshNode } = require('../dsh-node.js');
const { spawnWindowsDsh } = require('../dsh-runtime.js');

for (const dsh of [undefined, '0.3.0-rc.4', '0.3.0-rc.5', '0.4.0-alpha.1']) {
  for (const node of ['', 'invalid', 'v22.23.2', '24.14.0', '24.22.2', '25.9.0', '26.12.9', '26.13.0', '26.13.1-rc.1']) {
    assert.equal(supportsDshNode(node, dsh), false, node);
  }
  for (const node of ['v24.22.3', '24.23.0', '26.13.1', 'v26.15.1', '27.0.0']) {
    assert.equal(supportsDshNode(node, dsh), true, node);
  }
}
assert.equal(supportsDshNode('22.23.2', '0.1.1-rc.2'), true);
assert.equal(supportsDshNode('', '0.2.1-rc.2'), false);
assert.throws(() => spawnWindowsDsh('bad"path', 0, {}), /DSH/);
assert.throws(() => spawnWindowsDsh('dsh', 'abc', {}), /port/);
console.log('DSH Node version and launcher checks passed');
