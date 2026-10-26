# AGENTS.md — DSH Desktop Pure

面向在此仓库工作的智能体。规则来自用户的明确要求与实测教训，违反其中「硬性约束」「工作守则」两节视为错误行为。

## 项目速览

- Electron 桌面壳（`main.js` 单文件主进程），内嵌 DSH Web 界面。
- 壳自绘 UI：`titlebar.html` + `titlepreload.js`（标题栏/窗口控制），`menu.html` + `menupreload.js`（下拉菜单与模态卡片），经透明 `WebContentsView`（menuView）叠加渲染。
- 端点模型：`appState.endpoints`（`local` / `wsl` / `custom`），默认端口 3080。
- 包管理：**npm**（工作区里未跟踪的 `pnpm-lock.yaml` / `pnpm-workspace.yaml` 是遗留杂项，勿据此切换）。
- 版本约定：git tag 带 `v` 前缀（`v0.4.0`…）；当前开发分支 `v0.5.0`。

## 硬性约束

1. **永远不得使用系统弹窗**（`dialog.*` 全部 API）。`main.js` 已物理移除 `dialog` 导入；所有确认/提示走壳自绘：通用 `askShellConfirm()`（main.js）+ `menu.html` 的 `name:'confirm'` 卡片分支。`tools/selftest-titlebar.js` 有项目级守卫断言，违反直接测试失败。
2. **强杀策略维持 `taskkill /T /F` 整树连坐**（用户已拍板，勿改）。`/T` 会连带杀掉目标的全部后代——包括挂在 DSH 服务器进程树下的 agent 会话，以及 dev 场景下同树内的桌面端实例。这是已接受的连带效果；确认框文案的轻微夸大同样被接受。`ep.child` 是 cmd shim 包 node，必须保留 `/T`。
3. **退出语义统一**：托盘「退出」与标题栏「关机」按钮走同一个 `showShutdownDialog()`（勾选进程 + 清托盘），不要退回直接 `reallyQuit()`。`reallyQuit()` 只做兜底（无托盘时的 X、Ctrl+Q、关机弹窗确认后的执行）。
4. **设置持久化收口在 `applySetting(key, checked)`**：`promptOnClose` ↔ close-hint.json（取反存储）、四个 `defaultCheck*` ↔ shutdown-prefs.json。设置卡（menu.html `name:'settings'`，key 白名单在 `SETTINGS_DEFAULTS`）与关机弹窗内的「设置」面板共用这两个文件——改存储格式必须同时改两处渲染。

## 验证惯例

- 每次改动后：`node --check main.js` + `npm run selftest:titlebar`。
- 触及服务器解析 / Windows 恢复 / 认证逻辑时跑全套：`selftest`、`selftest:windows`、`selftest:wsl`、`selftest:titlebar`、`tools/selftest-windows-auth.js`、`tools/selftest-windows-reuse-auth-ui.js`、`tools/selftest-remote-token.js`。
- 自测大量使用「锚点正则 + 字符窗口」（`{0,N}`）。在锚点上方插入新代码会把断言目标挤出窗口——写断言时就预留宽窗口，避免踩坑后再修。

## 开发-重启循环

- 启动 dev：`npm run dev`（后台任务）。就绪标志：日志出现 `web view -> http://127.0.0.1:3080/?token=REDACTED (Windows, reused)` 与 `[status: running]`。
- 重启前确认旧实例杀干净：`Get-Process -Name 'DSH Desktop Pure','electron' -ErrorAction SilentlyContinue | Stop-Process -Force`。
- **攒一批改动重启一次**，不要每处几行 CSS/文案的微改都走全套 kill→dev→wait。
- :3080 上的 dsh 服务器可能就是**承载当前智能体会话的进程**：绝不杀它、关机弹窗不要勾选它、不要用「强制启动」。

## 环境事实（会过时，依赖前先验证一次）

- 直连 github.com 经本机代理 127.0.0.1 目前不通 → `git fetch/push` 失败时不要重复重试；用 GitHub API（web_fetch）核实远端，推送等代理恢复。
- 安装版位于 `D:\Software\DSH Desktop Pure`（v0.4.0 包，含「打包缺图标导致无托盘」旧 bug；`build.files` 已在 v0.5.0 分支修复）。
- dev 与安装版共享 userData（`%APPDATA%\DSH Desktop Pure`）与恢复文件（`dsh-local-recovery.bin`、`shutdown-prefs.json`）。

## 工作守则（用户纠正，2026-10）

1. **先请示后动工**：主线任务之外发现的疑似问题，一句话汇报 + 等用户决定；不要先展开调查性读码和方案分析（教训：/T 连坐事件，8 个准备调用因「不修」全部作废）。
2. **同类查询合并成一次**：进程树 / 端口属主 / 父链 / 启动时间这类取证，一条脚本一次问全，不要拆成 5–6 次 pwsh。
3. **不做可预测的重复失败**：已知失败原因（代理不通、后台 job 已死）未消除时，不重试同一操作。
4. **工具参数一次用对**：结构化参数（如 `lingshu_cg` 的 `op`、`tags` 数组）失败一次就对照 help 修正，同型错误不许连撞两次。
5. **无关调用零容忍**：动手前确认每个调用服务于当前待办；历史事件里出现过的读取（如与当前任务无关的样式文件）不要惯性重复。
6. **回复不复读**：同一结论（根因、决定）完整说一遍，后续一句话指代即可。
7. **用中文思考**：内部推理（thinking）也用中文，与对话语言一致；代码、命令、标识符等技术符号保持原文。
