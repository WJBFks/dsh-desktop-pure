# DSH Desktop Pure

> DeepSeek Harness（`dsh web`）的**零侵入纯 WebUI 桌面套壳**：用 Electron 把本地 Harness 网页应用装进原生桌面窗口，**不修改 DSH 源程序的任何代码、资源与配置**。

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Electron](https://img.shields.io/badge/Electron-31-47848F.svg)](https://www.electronjs.org)
[![平台](https://img.shields.io/badge/平台-Windows%20已发布%20·%20macOS%2FLinux%20即将发布-orange.svg)](#跨平台)

**语言 / Language**：🇨🇳 [中文](./README.md)（默认） · 🇬🇧 [English](./README.en.md)

<p align="center">
  <img src="./assets/hello-zh.png" alt="DSH Desktop Pure 界面预览（中文）：自绘标题栏（菜单 + 居中状态 + 浏览器打开 + 窗口控制）" width="100%">
</p>

## ✨ 亮点

- **零侵入**：不修改 DSH 代码 / 资源 / 配置，只作为独立桌面外壳运行。
- **多端点**：支持 Windows 本机、WSL、自定义远程地址，切换端点不丢失页面会话。
- **关机弹窗**：标题栏「关机」按钮列出当前 DSH 进程（本端/外部 × 本地/远程）供勾选，确认后一并退出；桌面端设置集中在「桌面端配置」页。
- **WSL 引导**：WSL / Node / DSH 未就绪时提供四步引导页，可自动安装并连接。
- **Windows 启动失败引导**：Windows 本机连接失败时另外提供三步引导（Node/npm、DSH、启动连接）；安装只在用户点击后执行。
- **原生体验**：自绘标题栏、菜单、托盘、主题切换，保持桌面端使用习惯；所有确认提示均为壳自绘，不使用系统弹窗。

## 📌 与 DSH 完全独立（重要声明）

**DSH Desktop Pure 与 DSH 是完全独立的项目，二者可以分开更新：**

- ✅ 你可以**只更新 DSH 而不更新 DSH Desktop Pure**（`npm update -g @deepseek-ai/dsh` 后重启本应用即可）；
- ✅ 应用与 DSH 可独立更新，但 DSH 的认证或协议变化可能要求升级 DSH Desktop Pure；v0.4.0 的 Token 认证适配、v0.5.0 的恢复凭据失效自愈就是一个例子。
- ✅ 本应用对 DSH 的读取有降级路径；若 DSH 更新导致兼容性问题，可能需要根据提示升级桌面端，而不保证旧版本始终无需调整。

## 🔐 DSH Web Token 兼容性

DSH 自 **v0.1.2-alpha.1** 起引入 Web 界面访问 Token 认证（见官方 [dsh-v0.1.2-alpha.1 release](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.1.2-alpha.1)，2026-08-27）。当前实测 DSH 版本为 `0.1.2-rc.1`。

DSH Desktop Pure v0.4.0 已适配：自动启动输出的 Token URL 与 `303`/cookie 握手、Windows 手动输入完整 URL 或仅 Token、远程端点 Token，以及标题栏 Token 默认脱敏并支持悬停显示。Token 认证不是模型 API key，应用不会绕过认证；未来 DSH 版本的兼容性仍需按实际认证/协议变化确认。
- **Windows token 恢复**：新版 token DSH 启动成功后加密保存最小恢复凭据；桌面进程异常退出但 dsh web 遗留时，下次启动会核验端口进程身份（含 `--port 0` 动态端口）并严格验证 token 的 303/cookie 握手后自动复用，后续健康检查和会话复用也沿用该握手。正常退出仅停止已验证的恢复进程，且成功后才清理记录；子进程异常退出会清理记录。v0.5.0 起凭据无法验证时可确认并自动重启旧 DSH 完成自愈。明确的 DSH 401 快速失败，陌生 401 不会被当作 DSH。其他终端手动启动且本应用从未拿到 token 时，需使用终端打印的完整 URL。

## 设计原则

| 原则 | 含义 |
| --- | --- |
| **零侵入 DSH 本体** | 壳里**不包含任何 DSH 代码、前端资源或配置**；不 patch、不 hook、不改动 DSH 安装目录里的任何文件 |
| **仅读取** | 对 DSH 的一切交互都是只读的：HTTP 探测端口、读取自己拉起的子进程 stdout、spawn / kill 自己拉起的 `dsh web` 进程 |
| **纯 WebUI 套壳** | 界面默认由 `dsh web` 提供；壳只绘制**自己的**标题栏 / 下拉菜单 / 加载页 / **内置 DSH Desktop Pure 页** / 托盘（几个壳自有的静态 HTML），从不注入或修改 Harness 的 DOM |
| **不修改源程序** | Harness 页面、`window.__DSH_BOOT__` 注入、`/api/*` RPC 全部原样来自 `dsh web` 进程，壳只负责把它加载进来并加桌面化外壳 |

## 功能

- **端口策略（单端口，绝不静默漂移）**：复用优先（端口已有 Harness → 直接复用，状态标注「已复用」）；端口空闲 → 自动拉起 `dsh web`；被其他进程占用 → 弹窗给出**进程名 + PID**，「重试 / 改用 DSH Desktop Pure / 退出」。
- **自绘单行标题栏**：状态点（🔵 Pure 页 / 🟢 已连接 / 🟡 启动中 / 🔴 已断开）+ `文件 / 视图 / 服务器` 菜单（固定在按钮正下方弹出、打开时 hover 即切换）+「在浏览器中打开」+「关机」+ 窗口控制（Win/Linux 自绘，macOS 原生交通灯）；窗口标题固定为 *DSH Desktop Pure*。
- **关机弹窗与关闭提示**：「关机」按钮弹出壳自绘确认窗，列出已开启的 DSH 进程（本端启动 / 外部启动 × 本地 / 远程四象限，远程仅展示），勾选者随桌面端一并退出，默认勾选可在「桌面端配置 → 关机」设置；`✕` 关闭弹出「隐藏到系统托盘」提示，可勾选「不再提示」。
- **内置「桌面端配置」页（DSH Desktop Pure 页）**：标题栏「文件」左侧的「页面」按钮可下拉切换 **桌面端配置 / DSH Web**。纯页参考 DSH Web 设置页风格（启动 / 外观 / DSH Web / 关机 / 更新日志 / 关于 六个分区），支持浅色 / 深色，并提供全屏 / 卡片布局切换（持久化）；DSH Web 分区支持**多端点 Tab**——自动判断当前系统（Windows 本机）、自动检测并拉起 WSL 内的 dsh web、可添加自定义远程地址（持久化）；Windows 本机启动失败时提供三步引导（Node/npm / DSH / 启动连接），支持复制手动命令、重新检测，并显示安装进度与失败信息；Node 一键安装使用 `winget` 的 `OpenJS.NodeJS.LTS`，缺少 winget 时提示从 [nodejs.org](https://nodejs.org/) 手动安装 LTS；DSH 一键安装执行 `npm install -g @deepseek-ai/dsh`，均仅在用户点击后执行；**完全独立于 dsh web**——服务未启动也能用；启动默认打开 Windows 页面，连不上则停留在端点自己的路由层状态页，不退出应用。
- **系统托盘**：点 `✕`（带可关闭的提示）或「文件 → 最小化到托盘」隐藏到托盘，**dsh 服务器后台继续运行**；托盘右键：打开窗口 / 重启 dsh 服务器 / 退出（「退出」与标题栏「关机」走同一确认弹窗，所有退出路径都会移除托盘图标）。
- **重启 dsh 服务器**：一键重启（兼容自建 / 复用实例），期间显示主题感知加载页，**不退出应用**；失败仅弹非阻塞警告，可重试。
- **主题**：浅色 / 深色 / 跟随系统（`nativeTheme`，持久化到 `userData/theme.json`），壳 UI 自动换肤。
- **安全加固**：渲染进程 `sandbox` + `contextIsolation` + 无 `nodeIntegration`；导航白名单为 loopback + 已注册端点主机（WSL IP / 远程地址）；其它外链交系统浏览器；禁用 `<webview>`。
- **版本漂移安全**：对 DSH 的每一处读取都有降级路径——失效时警告 / 保守处理，**绝不崩溃**。
- **关于页版本检查**：shell ready 后会非阻塞地自动检查一次 GitHub 最新正式 Release，关于页仍可手动检查，并显示 `current` / `new` / `ahead` / `none` / `error` 状态。有更新时右上角显示黄色感叹号，点击直达桌面端配置页的关于分区，更新区域会高亮；无更新或检查失败不会显示更新提示。若 Release 提供 assets，则通过系统浏览器提供手动安装下载入口；不会自动覆盖或执行安装。预发布版本不作为默认升级目标，GitHub 限流或离线时可重试并回退到 Release 页面。

## 🔐 DSH Web Token 兼容性

DSH 自 **v0.1.2-alpha.1** 起引入 Web 界面访问 Token 认证（见官方 [dsh-v0.1.2-alpha.1 release](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.1.2-alpha.1)，2026-08-27）。当前实测 DSH 版本为 `0.1.2-rc.1`。

DSH Desktop Pure v0.4.0 已适配自动启动 Token URL 与 `303`/cookie 握手、Windows 手动输入完整 URL 或仅 Token、远程端点 Token，以及标题栏 Token 默认脱敏并支持悬停显示；v0.5.0 起恢复凭据无法验证时可确认并自动重启旧 DSH 完成自愈。Token 不是模型 API key，应用不会绕过认证；未来 DSH 版本仍需按实际认证/协议变化确认兼容性。
- **Windows token 恢复**：新版 token DSH 启动成功后加密保存最小恢复凭据；桌面进程异常退出但 dsh web 遗留时，下次启动会核验端口进程身份（含 `--port 0` 动态端口）并严格验证 token 的 303/cookie 握手后自动复用，后续健康检查和会话复用也沿用该握手。正常退出仅停止已验证的恢复进程，且成功后才清理记录；子进程异常退出会清理记录。明确的 DSH 401 快速失败，陌生 401 不会被当作 DSH。其他终端手动启动且本应用从未拿到 token 时，需使用终端打印的完整 URL。
- **单实例**：重复启动把已有窗口提到前台。

## 跨平台

| 平台 | 测试状态 | 安装包 |
| --- | --- | --- |
| **Windows** | ✅ 已完整测试 | ✅ 已发布 |
| **macOS** | ⚠️ 暂未测试 | ⚠️ 即将发布 |
| **Linux** | ⚠️ 暂未测试 | ⚠️ 即将发布 |

> 代码层已完成全平台分支（进程管理、端口识别、窗口样式、快捷键、主题、托盘）；macOS / Linux 可自行构建体验，欢迎测试反馈与 PR。

## 后续计划（Roadmap）

1. **自定义端口** —— 已支持 `--port` / `DSH_DESKTOP_PORT`；计划增强为界面化配置 + 持久化。
2. **远程 DSH Web 增强** —— 自定义远程地址已支持（v0.3.0，只读连接）；后续可评估远端启动 / 重启等管理能力。
3. **配套 DSH 插件（增强桌面端体验）** —— 以 DSH 插件形式提供增强能力。**定位明确**：开发重心**始终在桌面端本体**，不会转移到「插件 ↔ 桌面端联动」；插件是**可选增强**，**不安装插件也保留绝大部分正常体验**，桌面端绝不依赖插件即可完整使用。

## 安装与运行

1. **Windows 启动失败时**：按页面三步引导分别处理 Node/npm、DSH 与启动连接。Node 可点击一键安装（需要 winget），DSH 可点击一键执行全局 npm 安装；也可复制手动命令或重新检测。缺少 winget 时，请从 [nodejs.org](https://nodejs.org/) 手动安装 LTS 版 Node.js。

   手动安装 DSH：

   ```bash
   npm install -g @deepseek-ai/dsh
   ```

2. **Windows 用户**：到 [Releases](https://github.com/WJBFks/dsh-desktop-pure/releases) 下载 Windows 安装包，安装后双击运行即可。

> 其他平台的构建方式、从源码运行、命令行配置等，详见 [详细说明](./docs/DETAILS.md)。

## 更多文档

- 📖 **[详细说明](./docs/DETAILS.md)** —— 行为说明 / 从源码运行 / 升级 DSH / 安全说明 / 目录结构 / 打包发布，面向进阶用户与贡献者。
- 📝 **[更新日志](./CHANGELOG.md)** —— 各版本的重要变更（[English](./CHANGELOG.en.md)）。

## License

[MIT](./LICENSE) © 2026 WJBFks
