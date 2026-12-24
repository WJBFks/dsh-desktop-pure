'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function extractFunction(source, name) {
  const asyncAt = source.indexOf('async function ' + name + '(');
  const start = asyncAt === -1 ? source.indexOf('function ' + name + '(') : asyncAt;
  assert.notEqual(start, -1, 'missing ' + name);
  const body = source.indexOf('{', start); let depth = 0;
  for (let i = body; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('unterminated ' + name);
}
function button(page) {
  return {
    disabled: false, textContent: '', attributes: { 'data-startup-page': page },
    setAttribute(name, value) { this.attributes[name] = String(value); },
    getAttribute(name) { return this.attributes[name] || null; }
  };
}

const html = fs.readFileSync(path.join(__dirname, '..', 'pure.html'), 'utf8');
const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
const sections = [];
const settings = vm.createContext({
  pendingPureSection: null, enterPureView() {},
  flushPendingPureSection() { sections.push(settings.pendingPureSection); }
});
vm.runInContext(extractFunction(main, 'openDesktopSettings'), settings);
settings.openDesktopSettings();
settings.pendingPureSection = 'about';
settings.openDesktopSettings();
assert.deepEqual(sections, ['startup', 'startup'], 'reopening settings returns to Startup');
assert.doesNotMatch(html, /data-section="web"/);
const local = button('local'); const wsl = button('wsl'); const pure = button('pure');
const dialog = { open: false, showCount: 0, closeCount: 0, showModal() { this.open = true; this.showCount++; }, close() { this.open = false; this.closeCount++; } };
const calls = [];
let promptFailure = true;
const context = vm.createContext({
  startupChoices: { querySelectorAll: () => [pure, local, wsl] }, startupLocal: { textContent: '' }, startupWslDetail: { textContent: '' },
  lastInfo: { platform: 'win32' }, startupStatus: { textContent: '' }, startupDialog: dialog,
  startupPromptLocal: { focusCount: 0, focus() { this.focusCount++; } }, startupState: null,
  startupPromptWsl: { disabled: false }, startupPromptLater: { disabled: false }, startupPromptStatus: { textContent: '' },
  startupPendingPage: null, startupError: '', startupPromptClosed: false, startupPromptPending: false,
  api: { chooseStartupPage: (page) => { calls.push(page); return Promise.resolve(promptFailure ? { ok: false, error: 'write failed' } : { ok: true }); } }, Promise
});
vm.runInContext([
  extractFunction(html, 'applyStartup'), extractFunction(html, 'saveStartupSelection'), extractFunction(html, 'chooseStartupPrompt'), extractFunction(html, 'maybeShowStartupPrompt')
].join('\n'), context, { filename: 'pure.html (startup settings)' });

async function run() {
context.applyStartup({ page: null, wslAvailable: true, detecting: false }, 'win32');
assert.equal(context.startupLocal.textContent, 'Windows');
assert.equal(wsl.disabled, false);
assert.equal(local.getAttribute('aria-pressed'), 'true', 'an unset startup preference defaults to Windows');
assert.match(context.startupStatus.textContent, /默认 Windows/);
assert.doesNotMatch(html, /startupSave|>保存设置</);
const saves = [];
let finish;
context.api.setStartupPage = page => {
  saves.push(page);
  return new Promise(resolve => { finish = resolve; });
};
const first = context.saveStartupSelection('local');
finish({ ok: true });
await first;
assert.equal(context.startupState.page, 'local', 'a first click can explicitly save the local default');
await context.saveStartupSelection('local');
const pending = context.saveStartupSelection('wsl');
assert.equal(local.disabled, true);
context.applyStartup({ page: 'local', wslAvailable: true }, 'win32');
assert.equal(wsl.getAttribute('aria-pressed'), 'true', 'live updates preserve a pending choice');
await context.saveStartupSelection('pure');
assert.deepEqual(saves, ['local', 'wsl'], 'skip saved choices and concurrent writes');
finish({ ok: false, error: 'write failed' });
await pending;
assert.equal(local.getAttribute('aria-pressed'), 'true', 'restore the saved option on failure');
assert.equal(context.startupStatus.textContent, 'write failed');
assert.equal(local.disabled, false);
context.api.setStartupPage = async () => { throw Error('IPC'); };
await context.saveStartupSelection('pure');
assert.match(context.startupStatus.textContent, /保存失败/);
assert.equal(local.getAttribute('aria-pressed'), 'true');
context.api.setStartupPage = async page => { saves.push(page); return { ok: true }; };
await context.saveStartupSelection('pure');
assert.equal(pure.getAttribute('aria-pressed'), 'true');
assert.match(context.startupStatus.textContent, /下次启动/);
context.applyStartup({ page: 'pure', wslAvailable: false, detecting: true }, 'linux');
assert.equal(context.startupLocal.textContent, '本机');
assert.equal(wsl.disabled, true);
assert.match(context.startupWslDetail.textContent, /正在检测/);
await context.saveStartupSelection('wsl');
assert.deepEqual(saves, ['local', 'wsl', 'pure']);
context.applyStartup({ page: 'wsl', wslAvailable: false, detecting: false }, 'win32');
assert.match(context.startupWslDetail.textContent, /不可用/);
assert.match(context.startupStatus.textContent, /保留启动偏好/);

context.maybeShowStartupPrompt({ prompt: true });
assert.equal(dialog.open, true); assert.equal(dialog.showCount, 1);
await context.chooseStartupPrompt(null);
assert.equal(dialog.open, true, 'failed prompt choice remains open for retry');
assert.equal(context.startupPromptStatus.textContent, 'write failed');
assert.equal(context.startupPromptLater.disabled, false, 'failed prompt choice re-enables controls');
promptFailure = false;
await context.chooseStartupPrompt(null);
assert.equal(dialog.open, false); assert.equal(dialog.closeCount, 1); assert.deepEqual(calls, [null, null]);
context.maybeShowStartupPrompt({ prompt: true });
assert.equal(dialog.showCount, 1, 'ordinary updates cannot reopen a closed prompt');
console.log('startup settings UI self-test passed');
}

run().catch((error) => { console.error(error); process.exit(1); });
