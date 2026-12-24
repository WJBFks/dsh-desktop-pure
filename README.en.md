# DSH Desktop Pure

**Tested on Windows** with Pure 0.6.0, Electron 45.8.2 and Node.js 26.15.1. DSH `0.3.0-rc.4`, `0.3.0-rc.5` and `0.4.0-alpha.1` passed startup, authentication and WebUI loading checks. [Repeat the tests](./docs/DETAILS.en.md#compatibility-tests)

> A **zero-intrusion, pure-WebUI desktop shell** for DeepSeek Harness (`dsh web`): an Electron window that hosts the local Harness web app as a native desktop experience — **without modifying any DSH source code, resource, or configuration**.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Electron](https://img.shields.io/badge/Electron-45.8.2-47848F.svg)](https://www.electronjs.org)
[![Platform](https://img.shields.io/badge/Platform-Windows%20released%20%C2%B7%20macOS%2FLinux%20coming%20soon-orange.svg)](#platform-support)

**Language**：🇨🇳 [中文](./README.md)（default） · 🇬🇧 [English](./README.en.md)

<p align="center">
  <img src="./assets/hello-en.png" alt="DSH Desktop Pure UI preview (English): self-drawn title bar (menus + centered status + open-in-browser + window controls)" width="100%">
</p>

## 📌 Fully independent from DSH (important)

**DSH Desktop Pure and DSH are completely independent projects that can be updated separately:**

- ✅ You can **update DSH alone without updating DSH Desktop Pure** — just run `npm update -g @deepseek-ai/dsh` and restart this app;
- ✅ The app and DSH can be updated independently, but DSH authentication or protocol changes may require a DSH Desktop Pure upgrade; v0.4.0's token-authentication adaptation and v0.5.0's recovery-credential self-heal are examples.
- ✅ The app has degradation paths for DSH reads; if a DSH update causes a compatibility issue, follow the guidance and upgrade the desktop shell when needed rather than assuming every older shell remains compatible.

## 🔐 DSH Web token compatibility

DSH Desktop Pure supports DSH's Web token authentication from v0.4.0: the Token URL and `303`/cookie handshake emitted during automatic startup, complete-URL or token-only input for Windows manual authentication, remote-endpoint tokens, and title-bar token redaction with hover reveal; from v0.5.0, an unverifiable recovery credential can self-heal by confirming and restarting the old DSH. A Web token is not a model API key, and the app does not bypass authentication; compatibility with future DSH versions must still be checked against their authentication/protocol changes.

- **Windows token recovery**: after a newer token-based DSH starts successfully, the app encrypts and stores only the minimum recovery credential; if the desktop process exits abnormally while dsh web remains, the next launch verifies the listener identity (including a dynamic `--port 0` launch) and strictly validates the token 303/cookie handshake before reuse. Later health checks and session reuse use that handshake too. Normal exit stops only the verified recovery process and clears the record only after success; an unexpected child exit clears it. An explicit DSH 401 fails fast, and an arbitrary 401 is never treated as DSH. If another terminal started the instance and this app has never received its token, use the complete URL printed there.

## Design principles

| Principle | Meaning |
| --- | --- |
| **Zero intrusion into DSH** | The shell contains **no DSH code, frontend assets, or configuration**; it never patches, hooks, or modifies anything in DSH's installation |
| **Read-only** | Every interaction with DSH is read-only: HTTP port probing, reading the stdout of a process *it* spawned, spawning/killing *its own* `dsh web` child |
| **Pure WebUI shell** | The UI is served by `dsh web` by default; the shell only draws **its own** title bar / dropdown menus / loading page / **built-in DSH Desktop Pure page** / tray (a few shell-owned static HTML files) and never injects into or modifies the Harness DOM |
| **No source modification** | The Harness page, the `window.__DSH_BOOT__` injection, and the `/api/*` RPC all come verbatim from the `dsh web` process; the shell just loads it and wraps it in desktop chrome |

## Features

- **Port policy (single port, never silently drifts)**: reuse first (a Harness already on the port → reused, marked "reused"); free port → auto-spawn `dsh web`; held by another process → dialog with **process name + PID**, "Retry / Close".
- **Self-drawn one-row title bar**: status dot (🔵 Pure page / 🟢 connected / 🟡 starting / 🔴 disconnected) + `File / View / Server` menus (pinned directly under the button, hover-switch while open) + "open in browser" + shutdown button + window controls (drawn on Win/Linux, native traffic lights on macOS); window title pinned to *DSH Desktop Pure*.
- **Shutdown dialog & close notice**: the shutdown button opens a shell-drawn confirm dialog listing running DSH processes in four quadrants (shell-started / externally-started × local / remote; remote is display-only), and checked processes exit with the shell; default checks are configured in Desktop Settings → Shutdown. `✕` shows a "hides to the system tray" notice with a "don't show again" checkbox.
- **Desktop Settings** works independently of DSH Web. Startup shows connection status, local and WSL service controls, and the default page. Appearance, Shutdown, Changelog and About provide preferences and update information.
- **Remote connections** use HTTP(S) links or SSH tunnels. Errors and retry controls stay on the connection page.
- **System tray**: `✕` (with an optional, dismissible notice) or "File → Minimize to tray" hides the window while **the dsh server keeps running in the background**; tray right-click: Show window / Restart dsh server / Quit ("Quit" opens the same shutdown dialog as the title-bar button; every exit path removes the tray icon).
- **Restart dsh server**: one-click restart (works for self-spawned and reused instances) with a theme-aware loading page; the app **never quits** on restart; failures show a non-blocking warning and are retryable.
- **Theme**: light / dark / follow system (`nativeTheme`, persisted to `userData/theme.json`); shell UI re-skins automatically.
- **Hardened security**: renderer `sandbox` + `contextIsolation` + no `nodeIntegration`; only loopback navigation/popups; remote links go to the OS browser; all `<webview>` disabled.
- **Version-drift safe**: every read of DSH has a degradation path — a warning / conservative branch, **never a crash**.
- **Single instance**: re-launching focuses the existing window.
- **Release check in About**: after the shell is ready, it performs one non-blocking automatic check of GitHub's latest stable Release; the About page still supports manual checks and shows `current` / `new` / `ahead` / `none` / `error` states. When an update is available, a yellow exclamation mark appears in the top-right; clicking it opens Desktop Settings → About and highlights the update area. No update notice is shown for an up-to-date result or a failed check. Release assets are offered as manual downloads through the system browser; the app never overwrites or executes an installer. Pre-releases are not default upgrade targets; rate limits or offline failures can be retried with Release-page fallback.

## Platform support

| Platform | Test status | Installer |
| --- | --- | --- |
| **Windows** | ✅ Fully tested | ✅ Released |
| **macOS** | ⚠️ Not tested yet | ⚠️ Coming soon |
| **Linux** | ⚠️ Not tested yet | ⚠️ Coming soon |

> Code-level platform branching is complete (process management, port discovery, window chrome, shortcuts, theme, tray); macOS / Linux users can build it themselves — test feedback and PRs are welcome.

## Default page and remote connections

1. Open Pages → Desktop Settings → Startup. Selecting a default page card saves it immediately for the next launch. The connection tabs below determine which connection the action buttons use.
2. Select Add. Choose Link for an existing DSH Web URL or SSH to forward the service over a tunnel. On Windows, you can select a system OpenSSH profile.
3. Save the connection and open it in Pure or your browser. DSH Web must already be running on the remote machine. Verify the SSH host key in a terminal before the first connection.

Pure detects the remote DSH port and assigns a fixed local forwarding port to each SSH connection starting at `51230`. To change it, open Edit, enable “设置本地转发端口”, enter an available port, save and reconnect. [Port settings, sign-in and troubleshooting](./docs/DETAILS.en.md#remote-connections)

## Roadmap

- Evaluate service management for remote DSH instances.
- Explore an optional DSH plugin while keeping the desktop app independent.

## Install & run

Current DSH versions require Node.js 24.22.3 or later within 24.x, or 26.13.1 or later. Windows and WSL use separate Node.js installations. Remote-only connections require no local DSH installation.

1. Download and run the [Windows x64 installer](https://github.com/WJBFks/dsh-desktop-pure/releases/latest). SSH connections require the system `ssh` client.
2. To run DSH locally, follow the Windows setup guide or install Node.js and run `npm install -g @deepseek-ai/dsh`. For WSL, install both inside the distribution.

> For building on other platforms, running from source, and command-line configuration, see the [detailed reference](./docs/DETAILS.en.md).

## More documentation

- 📖 **[Detailed reference](./docs/DETAILS.en.md)** — behavior / running from source / upgrading DSH / security / directory layout / packaging, for power users and contributors.
- 📝 **[Changelog](./CHANGELOG.en.md)** — notable changes per release ([中文](./CHANGELOG.md)).

## License

[MIT](./LICENSE) © 2026 WJBFks
