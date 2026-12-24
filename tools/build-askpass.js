'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

function buildAskpass() {
  const source = path.join(__dirname, 'ssh-askpass.cs');
  const dir = path.join(__dirname, '..', 'out');
  const output = path.join(dir, 'pure-askpass.exe');
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(output) || fs.statSync(output).mtimeMs < fs.statSync(source).mtimeMs) {
    if (process.platform === 'win32') {
      const csc = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework', 'v4.0.30319', 'csc.exe');
      execFileSync(csc, ['/nologo', '/target:exe', '/out:' + output, source], { windowsHide: true });
    } else {
      execFileSync('mcs', ['-out:' + output, source]);
    }
  }
  return output;
}

exports.buildAskpass = buildAskpass;
exports.default = async context => {
  if (context.electronPlatformName === 'win32') buildAskpass();
};
if (require.main === module) buildAskpass();
