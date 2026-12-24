'use strict';

const { app, BaseWindow, WebContentsView, protocol, safeStorage } = require('electron');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const { setTimeout: sleep } = require('node:timers/promises');

app.setPath('userData', process.env.PURE_TEST_DATA);
protocol.registerSchemesAsPrivileged([{ scheme: 'dsh-resource', privileges: { standard: true } }]);

// Exercise the real settings renderer and preload without touching user preferences.
async function checkSettings(win) {
  const view = new WebContentsView({ webPreferences: {
    preload: join(__dirname, '..', 'purepreload.js'), sandbox: true, contextIsolation: true
  } });
  win.contentView.addChildView(view);
  view.setBounds({ x: 0, y: 0, width: 900, height: 700 });
  const wc = view.webContents;
  const info = {
    platform: 'win32', activeEndpoint: 'local', startup: { page: 'local', wslAvailable: true },
    endpoints: [
      { id: 'local', kind: 'local', name: 'Windows', status: 'online', port: 3080, dsh: 'dsh', url: 'http://127.0.0.1:3080/', serviceRunning: true, canStopService: true },
      { id: 'wsl', kind: 'wsl', name: 'WSL', distro: 'Ubuntu', wslDsh: '/usr/bin/dsh', status: 'unknown', port: 13080 },
      { id: 'remote', kind: 'custom', name: 'Remote', status: 'online', url: 'https://example.test/' }
    ]
  };
  let added, edited, addedPort;
  wc.ipc.handle('pure:edit-endpoint', (_event, id, patch) => {
    edited = { id, ...patch };
    return { ok: true };
  });
  const actions = [];
  wc.ipc.on('pure:probe-endpoint', (_event, id) => actions.push(['probe', id]));
  wc.ipc.on('pure:open-web', (_event, id) => actions.push(['pure', id]));
  wc.ipc.handle('pure:open-endpoint-browser', (_event, id) => {
    actions.push(['browser', id]);
    return { ok: true };
  });
  wc.ipc.handle('pure:set-startup-page', (_event, page) => {
    actions.push(['save', page]);
    info.startup.page = page;
    wc.send('pure:info', info);
    return { ok: true };
  });
  wc.ipc.on('pure:select-endpoint', (_event, id) => { info.activeEndpoint = id; });
  wc.ipc.handle('pure:manage-service', (_event, id, action) => {
    actions.push([action, id]);
    const ep = info.endpoints.find(item => item.id === id);
    ep.serviceRunning = ep.canStopService = action !== 'stop';
    ep.status = ep.serviceRunning ? 'online' : 'offline';
    ep.url = ep.serviceRunning ? 'http://127.0.0.1:13080/' : null;
    wc.send('pure:info', info);
    return { ok: true };
  });
  wc.ipc.handle('pure:get-info', () => info);
  wc.ipc.handle('pure:get-changelog', () => ({ ok: false }));
  wc.ipc.handle('pure:ssh-aliases', () => [
    { alias: 'fixture', host: 'host.test', user: 'demo', port: 2222 },
    { alias: 'other', host: '192.0.2.1', user: 'user2', port: 22 }
  ]);
  wc.ipc.handle('pure:add-endpoint', (_event, name, url, token, ssh, localPort) => {
    addedPort = localPort;
    added = { name, url, token, ssh };
    return { ok: true };
  });
  await wc.loadFile(join(__dirname, '..', 'pure.html'));
  const run = code => wc.executeJavaScript(code);
  async function waitFor(condition) {
    for (let i = 0; i < 100; i++) {
      if (await run(condition)) return;
      await sleep(20);
    }
    assert.fail(condition);
  }
  const onStartup = "document.querySelector('.nav-cell.active').dataset.section === 'startup'";
  await waitFor("!!document.querySelector('.startup-pane #epTabs [data-ep=local]')");
  assert.ok(await run(onStartup));
  await run("document.querySelector('.nav-cell[data-section=appearance]').click()");
  assert.ok(!await run(onStartup));
  wc.send('pure:show-section', 'startup');
  await waitFor(onStartup);
  assert.deepEqual(actions, [['probe', null], ['probe', null]], 'entering Startup only requests probes');
  await run("document.querySelector('[data-startup-page=pure] .startup-art').dispatchEvent(new MouseEvent('click', { bubbles: true }))");
  await waitFor("startupStatus.textContent.includes('已自动保存')");
  assert.equal(info.startup.page, 'pure');
  assert.equal(info.activeEndpoint, 'local');
  await run("document.querySelector('[data-ep=wsl]').click(); btnService.click()");
  await waitFor("serviceLabel.textContent === '关闭服务' && !btnRestart.disabled");
  await run("btnOpenWeb.click(); btnOpenBrowser.click(); btnRestart.click()");
  await waitFor("!btnRestart.disabled");
  await run("btnService.click()");
  await waitFor("serviceLabel.textContent === '启动服务' && btnRestart.disabled");
  await run("document.querySelector('[data-ep=remote]').click(); btnOpenWeb.click(); btnOpenBrowser.click()");
  assert.ok(await run("epService.hidden"));
  assert.deepEqual(actions.slice(2), [
    ['save', 'pure'], ['start', 'wsl'], ['pure', 'wsl'], ['browser', 'wsl'],
    ['restart', 'wsl'], ['stop', 'wsl'], ['pure', 'remote'], ['browser', 'remote']
  ]);
  await run("document.querySelector('[data-startup-page=remote]').click()");
  await waitFor("startupStatus.textContent.includes('Remote')");
  assert.equal(info.startup.page, 'remote');
  await run("document.querySelector('[data-ep=local]').click(); btnEditEp.click()");
  assert.ok(await run("windowsEditor.matches(':modal') && windowsEditor.querySelector('form').elements.displayName.value === 'Windows' && !epDialog.open"));
  await run("windowsEditor.querySelector('form').elements.displayName.value = 'draft'");
  wc.send('pure:info', { ...info, version: 'test' });
  await waitFor("brandVersion.textContent === 'vtest'");
  assert.equal(await run("windowsEditor.querySelector('form').elements.displayName.value"), 'draft');
  await run("windowsEditor.querySelector('form').requestSubmit()");
  await waitFor("!windowsEditor.open");
  assert.deepEqual(edited, { id: 'local', name: 'draft', port: 3080, url: '', dsh: 'dsh' });
  await run("document.querySelector('[data-ep=wsl]').click(); btnEditEp.click()");
  assert.ok(await run("wslEditor.matches(':modal') && wslEditor.textContent.includes('Ubuntu') && wslEditor.textContent.includes('/usr/bin/dsh')"));
  await run("wslEditor.querySelector('form').elements.dsh.value = '/custom/dsh'; wslEditor.querySelector('form').requestSubmit()");
  await waitFor("!wslEditor.open");
  assert.deepEqual(edited, { id: 'wsl', name: 'WSL', port: 13080, url: '', dsh: '/custom/dsh' });
  await run("epAddBtn.click()");
  assert.ok(await run("epDialog.matches(':modal') && !epFormName.value && !rowToken.hidden && !setToken.checked && tokenFields.hidden && sshDshPortField.hidden"));
  await run("epFormName.value = 'Remote'; epFormUrl.value = 'https://example.test/?token=fixture'; epFormUrl.dispatchEvent(new Event('input'))");
  assert.ok(await run("epFormUrl.value === 'https://example.test/?token=fixture' && epFormToken.value === 'fixture'"));
  assert.ok(await run("!setToken.checked && tokenFields.hidden"));
  await run("setToken.click()");
  assert.ok(await run("!tokenFields.hidden && epFormToken.value === 'fixture'"));
  await run("epFormToken.value = 'different'; epFormToken.dispatchEvent(new Event('input')); epFormSubmit.click()");
  assert.ok(await run("epDialog.open && !epFormErr.hidden && epFormUrl.value === 'https://example.test/?token=fixture'"));
  await run("setToken.click(); epFormSubmit.click()");
  await waitFor("!epDialog.open && !epFormToken.value");
  assert.deepEqual(added, { name: 'Remote', url: 'https://example.test/', token: 'fixture', ssh: null });
  await run("epAddBtn.click(); sshMode.click()");
  await waitFor("!sshAliases.disabled && sshAliases.options.length === 3");
  const chooseProfile = alias => run("sshAliases.value = '" + alias + "'; sshAliases.dispatchEvent(new Event('change'))");
  await chooseProfile('other');
  assert.ok(await run("epFormName.value === 'other' && sshHost.value === '192.0.2.1' && sshUser.value === 'user2' && sshPort.value === '22'"));
  await chooseProfile('fixture');
  assert.ok(await run("epFormName.value === 'fixture' && sshHost.value === 'host.test' && sshUser.value === 'demo' && sshPort.value === '2222' && epFormUrl.disabled"));
  const typeField = (id, value) => run(id + ".value = " + JSON.stringify(value) + "; " + id + ".dispatchEvent(new Event('input', { bubbles: true }))");
  const profileFields = { epFormName: 'fixture', sshHost: 'host.test', sshUser: 'demo', sshPort: '2222' };
  for (const [id, value] of Object.entries({ epFormName: 'Custom', sshHost: 'manual.test', sshUser: 'other', sshPort: '3333' })) {
    await typeField(id, value);
    assert.ok(await run("sshAliases.selectedIndex === 0 && sshAliases.selectedOptions[0].text.startsWith('选择主机')"), id);
    assert.deepEqual(await run("[epFormName.value, sshHost.value, sshUser.value, sshPort.value]"), Object.values({ ...profileFields, [id]: value }));
    await typeField(id, profileFields[id]);
    assert.equal(await run("sshAliases.value"), 'fixture');
  }
  assert.ok(await run("!sshDshPortField.hidden && !setDshPort.checked && sshDshPort.hidden && sshDshPort.disabled"));
  await run("setDshPort.click()");
  assert.ok(await run("!sshDshPort.hidden && !sshDshPort.disabled && !sshDshPort.required && sshDshPort.value === ''"));
  assert.ok(await run("!setForwardPort.checked && sshForwardPort.hidden && sshForwardPort.disabled && forwardPortHint.textContent.includes('51230')"));
  await typeField('sshDshPort', '3081');
  assert.ok(await run("!setToken.checked && tokenFields.hidden"));
  await run("setToken.click()");
  await typeField('epFormToken', 'example');
  assert.equal(await run("sshAliases.value"), 'fixture');
  await run("setDshPort.click()");
  assert.ok(await run("sshDshPort.hidden && sshDshPort.disabled"));
  await typeField('epFormToken', '');
  await run("epFormSubmit.click()");
  await waitFor("!epDialog.open");
  assert.deepEqual(added, { name: 'fixture', url: '', token: '', ssh: {
    host: 'fixture', user: '', port: '', remotePort: ''
  } });
  assert.equal(addedPort, null);
  info.activeEndpoint = 'ssh';
  info.endpoints.push({ kind: 'custom', id: 'ssh', name: 'fixture', ssh: added.ssh, sshLocalPort: 51230,
    status: 'unknown', sshReport: { installed: true, state: 'running', ports: [43210], checkedAt: Date.now() } });
  wc.send('pure:info', info);
  await waitFor("sshInstalled.textContent === '已安装' && sshState.textContent === '运行中' && sshPorts.textContent === '43210'");
  assert.equal(await run("valPort.textContent"), '43210（自动）');
  assert.equal(await run("sshLocalPort.textContent"), '51230');
  await run("document.querySelector('[data-startup-page=ssh]').click()");
  await waitFor("startupStatus.textContent.includes('fixture')");
  assert.equal(info.startup.page, 'ssh');
  wc.send('pure:info', { ...info, activeEndpoint: 'ssh', endpoints: [
    { kind: 'custom', id: 'ssh', name: 'fixture', sshLocalPort: 51230, ssh: { ...added.ssh, port: 3333, remotePort: 8080 }, status: 'unknown' }
  ] });
  await waitFor("valDsh.textContent === 'SSH 隧道' && valPort.textContent === '8080'");
  assert.ok(await run("!btnOpenBrowser.disabled && epService.hidden"));
  await run("btnEditEp.click()");
  await waitFor("!sshAliases.disabled && sshHost.value === 'host.test'");
  assert.ok(await run("!sshFields.hidden && sshAliases.value === '' && sshUser.value === 'demo' && sshPort.value === '3333'"));
  assert.ok(await run("setDshPort.checked && !sshDshPort.hidden && sshDshPort.value === '8080'"));
  assert.ok(await run("!setForwardPort.checked && sshForwardPort.hidden && sshForwardPort.disabled"));
  await run("setForwardPort.click()");
  assert.ok(await run("!sshForwardPort.hidden && sshForwardPort.value === '51230'"));
  await typeField('sshForwardPort', '65536');
  assert.ok(await run("!epForm.checkValidity()"));
  await typeField('sshForwardPort', '4111');
  await typeField('sshDshPort', '3081');
  await run("epFormSubmit.click()");
  await waitFor("!epDialog.open");
  assert.equal(edited.sshLocalPort, 4111);
  wc.send('pure:info', { ...info, activeEndpoint: 'ssh', endpoints: [
    { kind: 'custom', id: 'ssh', name: 'fixture', sshLocalPort: 4111, sshLocalPortManual: true, ssh: edited.ssh, status: 'unknown' }
  ] });
  await waitFor("sshLocalPort.textContent === '4111'");
  await run("btnEditEp.click()");
  await waitFor("!sshAliases.disabled && sshHost.value === 'host.test'");
  assert.ok(await run("setForwardPort.checked && !sshForwardPort.hidden && sshForwardPort.value === '4111'"));
  await run("setForwardPort.click(); epFormSubmit.click()");
  await waitFor("!epDialog.open");
  assert.equal(edited.sshLocalPort, null);
  assert.deepEqual(edited.ssh, { host: 'fixture', user: '', port: 3333, remotePort: '3081' });
  await run("btnEditEp.click()");
  await waitFor("!sshAliases.disabled && sshHost.value === 'host.test'");
  await chooseProfile('other');
  await typeField('epFormName', 'My own name');
  assert.ok(await run("sshAliases.value === '' && epFormName.value === 'My own name' && sshPort.value === '22'"));
  await chooseProfile('other');
  assert.ok(await run("sshAliases.value === 'other' && epFormName.value === 'other'"));
  await run("epFormCancel.click(); epAddBtn.click(); sshMode.click()");
  await waitFor("!sshAliases.disabled");
  await chooseProfile('fixture');
  await typeField('sshPort', '3333');
  await run("linkMode.click(); sshMode.click()");
  await waitFor("!sshAliases.disabled");
  assert.equal(await run("sshAliases.value"), '');
  await run("setForwardPort.click()");
  await typeField('sshForwardPort', '4022');
  await run("epFormSubmit.click()");
  await waitFor("!epDialog.open");
  assert.equal(addedPort, 4022);
  assert.deepEqual(added.ssh, { host: 'host.test', user: 'demo', port: '3333', remotePort: '' });
  wc.close();
}

async function smoke() {
  console.log('PURE_SMOKE runtime');
  assert.equal(process.versions.electron, require('../package.json').devDependencies.electron);
  const url = process.env.PURE_TEST_LOGIN;
  delete process.env.PURE_TEST_LOGIN;
  await app.whenReady();
  if (process.platform === 'win32') {
    assert.ok(safeStorage.isEncryptionAvailable());
    assert.equal(safeStorage.decryptString(safeStorage.encryptString('fixture')), 'fixture');
  }
  const win = new BaseWindow({ show: false });
  console.log('PURE_SMOKE settings');
  await checkSettings(win);
  const view = new WebContentsView({ webPreferences: {
    preload: join(__dirname, '..', 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false
  } });
  win.contentView.addChildView(view);
  view.setBounds({ x: 0, y: 0, width: 1024, height: 768 });
  const wc = view.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  console.log('PURE_SMOKE guide');
  await wc.loadFile(join(__dirname, '..', 'router.html'), {
    query: { ep: 'local', kind: 'windows', status: 'error', node: 'v24.14.0', npm: '11.9.0' }
  });
  assert.ok(await wc.executeJavaScript('!!document.getElementById("winNodeStatus") && !document.querySelector("[data-action=installnode]").disabled'));
  console.log('PURE_SMOKE auth-guide');
  await wc.loadFile(join(__dirname, '..', 'router.html'), {
    query: { ep: 'local', kind: 'windows', status: 'error', authRequired: '1' }
  });
  assert.ok(await wc.executeJavaScript('document.getElementById("winAuthInput")?.type === "password"'));
  console.log('PURE_SMOKE wsl-guide');
  await wc.loadFile(join(__dirname, '..', 'router.html'), {
    query: { ep: 'wsl', kind: 'wsl', step: 'install-node', wslInstalled: 'true', status: 'error',
      node: 'v22.23.2', npm: '10.9.8', dshVersion: '0.3.0-rc.4', dshPath: '/usr/bin/dsh' }
  });
  assert.ok(await wc.executeJavaScript('!!document.getElementById("wslNodeStatus") && !document.querySelector("[data-action=installnode]").disabled'));
  console.log('PURE_SMOKE remote-auth');
  await wc.loadFile(join(__dirname, '..', 'router.html'), { query: { ep: 'fixture', status: 'remote-auth' } });
  assert.ok(await wc.executeJavaScript('document.querySelector(".remote-auth input")?.type === "password" && document.querySelector(".remote-auth button").textContent === "重新连接"'));
  if (await require('../port-probe.js').probe(new URL(url).origin, { allowLoginPage: true }) === 'harness') {
    await wc.loadURL(new URL(url).origin);
    assert.ok(await wc.executeJavaScript('!!document.querySelector("#auth-card #token-form, #auth-card dsh-device-pairing")'));
  }
  console.log('PURE_SMOKE navigation');
  wc.on('did-fail-load', (_event, code) => console.log('PURE_SMOKE load-' + code));
  let navigated = false;
  wc.on('did-start-navigation', event => {
    if (event.isMainFrame && event.url === url) navigated = true;
  });
  await wc.loadURL(url);
  console.log('PURE_SMOKE event');
  assert.ok(navigated);
  console.log('PURE_SMOKE redirect');
  assert.ok(new URL(wc.getURL()).origin === new URL(url).origin && !new URL(wc.getURL()).searchParams.has('token'));
  console.log('PURE_SMOKE renderer');
  assert.ok(await wc.executeJavaScript('window.dshShell?.runtime === "electron" && typeof require === "undefined" && new URL("dsh-resource://file/a").hostname === "file"'));
  for (let i = 0; i < 100; i++) {
    if (await wc.executeJavaScript('!!document.querySelector("#root > *") && !!window.__DSH_BOOT__')) {
      console.log('PURE_SMOKE ready');
      wc.close();
      win.destroy();
      return;
    }
    await sleep(200);
  }
  throw new Error('DSH did not mount');
}

smoke().then(() => app.exit(0), error => {
  console.log('PURE_SMOKE_ERROR', error.name, error.code, error.errno);
  app.exit(1);
});
