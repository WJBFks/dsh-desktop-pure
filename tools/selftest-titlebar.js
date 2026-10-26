'use strict';

// Synthetic tests for the native-drag status hover path. They extract the
// production helpers without starting Electron or opening a real window.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const main = fs.readFileSync(path.join(root, 'main.js'), 'utf8');
const titlebar = fs.readFileSync(path.join(root, 'titlebar.html'), 'utf8');

function extractFunction(source, name) {
  const start = source.indexOf('function ' + name + '(');
  assert.notEqual(start, -1, 'missing production function ' + name);
  const body = source.indexOf('{', start);
  let depth = 0;
  for (let i = body; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error('unterminated production function ' + name);
}

const sent = [];
const context = vm.createContext({
  titlebarStatusHover: false,
  titlebarView: { webContents: { isDestroyed: () => false, send: (channel, value) => sent.push([channel, value]) } }
});
vm.runInContext([
  extractFunction(main, 'isScreenPointInContentRect'),
  extractFunction(main, 'shouldRevealTitlebarStatus'),
  extractFunction(main, 'setTitlebarStatusHover')
].join('\n'), context, { filename: 'main.js (titlebar helpers)' });

const content = { x: 100, y: 200 };
const status = { x: 400, y: 0, width: 160, height: 40 };
// Hover in / out and exact edges use synthetic screen coordinates.
assert.equal(context.shouldRevealTitlebarStatus({ x: 500, y: 220 }, content, status, true, true), true);
assert.equal(context.shouldRevealTitlebarStatus({ x: 660, y: 220 }, content, status, true, true), false);
assert.equal(context.shouldRevealTitlebarStatus({ x: 500, y: 240 }, content, status, true, true), false);
// Blur and hide must override a still-in-range pointer.
assert.equal(context.shouldRevealTitlebarStatus({ x: 500, y: 220 }, content, status, false, true), false);
assert.equal(context.shouldRevealTitlebarStatus({ x: 500, y: 220 }, content, status, true, false), false);
assert.equal(context.setTitlebarStatusHover(true), true);
assert.equal(context.setTitlebarStatusHover(true), false, 'unchanged hover must not cause extra renderer updates');
assert.equal(context.setTitlebarStatusHover(false), true);
assert.deepEqual(sent, [['titlebar:status-hover', true], ['titlebar:status-hover', false]]);

const redactorContext = vm.createContext({});
vm.runInContext(extractFunction(titlebar, 'redactTokenUrl'), redactorContext, { filename: 'titlebar.html (redactor)' });
assert.equal(redactorContext.redactTokenUrl('http://127.0.0.1/?token=secret&keep=yes'), 'http://127.0.0.1/?token=***&keep=yes');
// A status update is retained and rerendered when the main-process hover state
// changes; no title attribute remains as a second, stale reveal channel.
assert.match(titlebar, /currentStatus = status;/);
assert.match(titlebar, /if \(currentStatus\) apply\(currentStatus\);/);
assert.doesNotMatch(titlebar, /label\.title\s*=/);
assert.match(titlebar, /<div id="status">/);
assert.match(titlebar, /<span id="label">/);
assert.match(main, /screen\.getCursorScreenPoint\(\)/);
assert.match(main, /function isTitlebarSender\(event\)/);

// 关机 button: rendered between "open in browser" and the minimize group,
// wired through the window-control channel to reallyQuit (which destroys the
// tray icon before app.quit()).
const quitBtnAt = titlebar.indexOf('data-ctl="quit"');
const browserAt = titlebar.indexOf('data-ctl="open-browser"');
const sepAt = titlebar.indexOf('class="wc-sep"');
const minimizeAt = titlebar.indexOf('data-ctl="minimize"');
assert.ok(browserAt !== -1 && quitBtnAt !== -1 && sepAt !== -1 && minimizeAt !== -1, 'quit/browser/sep/minimize buttons must exist');
assert.ok(browserAt < quitBtnAt && quitBtnAt < sepAt && sepAt < minimizeAt, 'quit button must sit right of open-browser and left of minimize');
// 关机 now asks for confirmation first — as a SHELL-DRAWN modal (never a
// native dialog): title bar 'quit' -> showShutdownDialog(), which reuses the
// transparent menuView as a full-content-area backdrop and renders the card in
// menu.html. 退出 in the card sends menu action 'shutdown-quit' -> reallyQuit()
// (which destroys the tray icon before app.quit()); cancel/backdrop/Esc -> menu:close.
assert.match(main, /action === 'quit'[\s\S]{0,250}showShutdownDialog\(\)/);
assert.match(main, /function showShutdownDialog\(\)[\s\S]*'menu:show'[\s\S]*name: 'shutdown'[\s\S]*title: '退出桌面端并清掉托盘图标'[\s\S]*processes: collectRunningDshProcs\(\)/);
assert.doesNotMatch(main, /confirmQuitWithProcesses|showMessageBox[\s\S]{0,200}退出桌面端并清掉托盘图标/, '关机 must not use a native message box');
// PROJECT-WIDE BAN (user, permanent): the app must NEVER open a native
// dialog. dialog is not even imported; all confirmations go through the
// shell-drawn askShellConfirm / shutdown modal. Call-shape only (name + `(`)
// so explanatory comments naming the banned APIs still pass.
assert.doesNotMatch(main, /dialog\s*\.\s*(?:showMessageBox|showMessageBoxSync|showErrorBox|showOpenDialog|showSaveDialog|showInputBox|showCertificateTrustDialog|showTrustDialog|showItemInFolder)\s*\(/, 'main.js must not call electron dialog');
assert.doesNotMatch(main, /\n\s*dialog,/, 'main.js must not import dialog from electron');
assert.match(main, /function askShellConfirm\(opts\)/);
assert.match(main, /name: 'confirm'/);
assert.match(main, /id === 'confirm-button'/);
// Title-bar X (close) now shows a shell-drawn notice before hiding to tray:
// tray icon + dsh server keep running, and it tells the user how to really
// quit. tray present -> askShellConfirm; tray absent -> reallyQuit.
assert.match(main, /action === 'close'[\s\S]{0,350}handleCloseButtonClick\(\)/);
assert.match(main, /async function handleCloseButtonClick\(\)[\s\S]*if \(tray === null\) \{ reallyQuit\(\); return; \}[\s\S]*loadCloseHintDisabled\(\)[\s\S]*await askShellConfirm\(\{[\s\S]*窗口将隐藏到系统托盘[\s\S]*DSH 仍在后台运行[\s\S]*if \(answer === 1\) hideToTray\(\);/);
// 不再提示 checkbox: default off, persisted (close-hint.json) only when the
// tray button was actually clicked; menu.html renders it only when supplied.
assert.match(main, /checkbox: \{ label: '不再提示', checked: false \}/);
assert.match(main, /onCheckbox: \(checked, clickedIndex\) => \{[\s\S]*if \(clickedIndex === 1\) persistCloseHintDisabled\(checked\);/);
assert.match(main, /function closeHintFile\(\)[\s\S]*close-hint\.json/);
// Checkbox semantics: the modal sends the checked endpoint ids; before-quit
// stops all it owns when no selection was made (null), otherwise ONLY those.
assert.match(main, /'shutdown-quit': \(payload\) => \{[\s\S]*shutdownKillSelection = new Set\([\s\S]*reallyQuit\(\);/);
assert.match(main, /const killAll = shutdownKillSelection === null;/);
assert.match(main, /if \(ep\.child !== null && \(killAll \|\| shutdownKillSelection\.has\(ep\.id\)\)\) killChild\(ep\.child\);/);
assert.match(main, /function collectRunningDshProcs\(\)/);
// Quadrant labels: 本端/外部启动 × 本地/远程. 远程 = custom endpoints (view-only,
// listed but never killable); WSL children count as 本地. Default-check prefs
// per quadrant persist in userData/shutdown-prefs.json; only ownedLocal on.
assert.match(main, /（本端启动，本地）/);
assert.match(main, /（外部启动，本地）/);
assert.match(main, /（外部启动，远程）[\s\S]*killable: false, prefKey: 'externalRemote'/);
assert.match(main, /function loadShutdownPrefs\(\)[\s\S]*ownedLocal: true, ownedRemote: false, externalLocal: false, externalRemote: false/);
assert.match(main, /shutdown-prefs\.json/);
assert.match(main, /'menu:show'[\s\S]*defaultChecks: loadShutdownPrefs\(\)/);
assert.match(main, /ipcMain\.on\('menu:action'[\s\S]{0,1600}id === 'shutdown-prefs'[\s\S]*saveShutdownPanelPrefs\(payload\)[\s\S]*?return;[\s\S]*closeMenu\(\)/);
const menuHtml = fs.readFileSync(path.join(root, 'menu.html'), 'utf8');
assert.match(menuHtml, /id="confirm-checkbox" hidden/);
assert.match(menuHtml, /payload\.checked = cbBox\.checked/);
assert.match(menuHtml, /function renderConfirm\(data\)/);
assert.match(menuHtml, /api\.action\('confirm-button',\s*payload\)/);
assert.match(menuHtml, /data\.name === 'confirm'/);
assert.match(menuHtml, /id="modal-title"/);
assert.match(menuHtml, /同时关闭以下DSH进程/);
assert.match(menuHtml, />取消<\/button>[\s\S]*>退出<\/button>/);
assert.match(menuHtml, /modalConfirm[\s\S]{0,700}api\.action\('shutdown-quit',\s*ids\)/);
assert.match(menuHtml, /data\.name === 'shutdown'/);
assert.match(menuHtml, /box\.type = 'checkbox'/);
// Collapsible 设置 panel with the four quadrant default-check options; changes
// persist live via the shutdown-prefs action and re-apply to matching rows.
assert.match(menuHtml, /id="modal-settings-toggle"[\s\S]*设置/);
assert.match(menuHtml, /data-pref="ownedLocal"[\s\S]*默认勾选本端启动的本地DSH进程/);
assert.match(menuHtml, /data-pref="ownedRemote"/);
assert.match(menuHtml, /data-pref="externalLocal"/);
assert.match(menuHtml, /data-pref="externalRemote"/);
assert.match(menuHtml, /api\.action\('shutdown-prefs',\s*Object\.assign\(\{\}, shutdownDefaults\)\)/);
assert.match(menuHtml, /box\.checked = p\.killable !== false && shutdownDefaults\[box\.dataset\.pref\] === true/);
// Card must be centered in the stretched view (not pinned to the top).
assert.match(menuHtml, /#modal-card \{[\s\S]*top: 50%;[\s\S]*transform: translate\(-50%, -50%\)/);
// Red warning note (wording fixed by user request).
assert.match(main, /note: '勾选的DSH进程将随桌面端一起退出'/);
assert.match(menuHtml, /#modal-note \{[\s\S]*color: #e81123/);
// The #menu dropdown box is opaque and sized to the stretched view; it must
// be display:none during every stretched-card mode or it paints a full-window
// white sheet. resetCard() covers both stretched modes (shutdown/confirm).
assert.match(menuHtml, /function resetCard\(\)[\s\S]*menuEl\.style\.display = 'none'/);
assert.match(menuHtml, /function renderShutdown[\s\S]{0,200}resetCard\(\)/);
assert.match(menuHtml, /function renderConfirm[\s\S]{0,200}resetCard\(\)/);
assert.match(menuHtml, /function clear\(\)[\s\S]{0,200}menuEl\.style\.display = ''/);
assert.match(main, /function reallyQuit\(\)[\s\S]*tray\.destroy\(\)[\s\S]*app\.quit\(\)/);
// Settings UI lives on the Pure page (桌面端配置 → 关机 section), NOT in a
// shell card: no settings renderer or action channel may exist in the menu.
assert.match(main, /function stretchMenuCard\(\)/);
assert.match(main, /function applySetting\(key, value\)[\s\S]*persistCloseHintDisabled\(!checked\)/);
assert.match(main, /defaultCheckOwnedLocal: 'ownedLocal'/);
assert.strictEqual((main.match(/showSettings/g) || []).length, 0, 'settings card must not exist');
assert.strictEqual((main.match(/settings-set/g) || []).length, 0, 'settings-set channel must not exist');
// Pure page: snapshot carries settings; whitelisted key + push-back on save.
assert.match(main, /const PURE_SETTING_KEYS = \[[\s\S]*promptOnClose[\s\S]*defaultCheckOwnedLocal/);
assert.match(main, /settings: loadSettings\(\)/);
assert.match(main, /ipcMain\.handle\('pure:set-setting'[\s\S]*PURE_SETTING_KEYS\.indexOf\(key\)[\s\S]*applySetting\(key, Boolean\(value\)\)[\s\S]*pushPureInfo\(\)/);
// One unified stretched card: the two modal paths go through
// stretchMenuCard(); dropdown (openMenuAt) keeps its own z-order raise +
// narrow bounds and must NOT stretch.
const stretchCalls = (main.match(/stretchMenuCard\(\);/g) || []).length;
assert.strictEqual(stretchCalls, 2, 'askShellConfirm / showShutdownDialog must stretch via the helper');
assert.strictEqual((main.match(/removeChildView\(menuView\)/g) || []).length, 2); // helper + openMenuAt
const omBody = main.slice(main.indexOf('function openMenuAt('), main.indexOf('/** Hide the open menu. */'));
assert.ok(!omBody.includes('setBounds({ x: 0, y: TITLEBAR_HEIGHT, width: cw'), 'dropdown must keep its narrow bounds');
// Tray 退出 unified with the title-bar 关机 button: same dialog, not reallyQuit.
// (The literal string also appears in comments — count actual handler lines.)
const trayQuitHandlers = main.match(/click: \(\) => showShutdownDialog\(\)/g) || [];
assert.strictEqual(trayQuitHandlers.length, 1);
// The 关机 modal's 设置 panel keeps the 4 quadrant default-checks (live save)
// but must NOT re-expose the close hint (Pure page owns that one).
assert.strictEqual((menuHtml.match(/promptOnClose/g) || []).length, 0, 'close hint lives only on the Pure page');
assert.match(menuHtml, /data-pref="ownedLocal"[\s\S]*默认勾选本端启动的本地DSH进程/);

console.log('titlebar hover self-test passed');
