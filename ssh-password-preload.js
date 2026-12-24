'use strict';
const { ipcRenderer } = require('electron');

ipcRenderer.once('ssh:challenge', (_event, { target, message, retry }) => {
  const field = document.getElementById('secret');
  document.getElementById('host').textContent = target;
  const account = /^(.+)'s password:$/i.exec(message);
  document.getElementById('prompt').textContent = account ? account[1] + ' 的 SSH 密码' : message;
  if (retry) {
    const notice = document.getElementById('notice');
    notice.classList.add('retry');
    notice.textContent = '认证未通过，请重新输入。';
  }
  let sent = false;
  function finish(value) {
    if (sent) return;
    sent = true;
    field.value = '';
    ipcRenderer.send('ssh:answer', value);
  }
  document.querySelector('form').addEventListener('submit', event => {
    event.preventDefault();
    finish(field.value);
  });
  document.getElementById('cancel').addEventListener('click', () => finish(null));
  document.addEventListener('keydown', event => { if (event.key === 'Escape') finish(null); });
  field.focus();
});
