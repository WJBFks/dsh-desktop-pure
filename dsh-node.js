'use strict';

// Shared by the main process and the sandboxed setup guide (classic script).
// This is the external CLI's engines.node range, not Electron's embedded Node.
function supportsDshNode(nodeVersion, dshVersion) {
  const parts = /^v?(\d+)\.(\d+)\.(\d+)(?:\+[\w.-]+)?$/.exec(String(nodeVersion || '').trim());
  if (!parts) return false;
  const [, major, minor, patch] = parts.map(Number);
  // Keep existing pre-0.3 installations usable. New installations use npm latest.
  if (/^v?0\.[012]\./.test(dshVersion || '')) return true;
  if (major === 24) return minor > 22 || (minor === 22 && patch >= 3);
  return major > 26 || (major === 26 && (minor > 13 || (minor === 13 && patch >= 1)));
}

if (typeof module !== 'undefined') module.exports = { supportsDshNode };
