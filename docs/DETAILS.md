# DSH Desktop Pure · 详细说明

> 本文档收录面向**进阶用户与贡献者**的细节：行为说明、从源码运行、升级 DSH、安全说明、目录结构、打包发布。普通用户看 [README](../README.md) 即可。

**语言 / Language**：🇨🇳 [中文](./DETAILS.md)（默认） · 🇬🇧 [English](./DETAILS.en.md)

## 行为说明

- **生命周期**：`✕` / 「文件 → 最小化到托盘」= 隐藏到托盘（dsh 服务器继续运行；`✕` 默认先弹「窗口将隐藏到系统托盘」提示，可在「桌面端配置 → 关机」关闭该提示，提示框内也有「不再提示」复选框，仅点「最小化到托盘」时保存）；标题栏「关机」与托盘「退出」= 真正退出，弹出关机确认窗；清理进程按关机窗内勾选执行（默认全停路径保留：非关机入口的退出全停自己拉起的进程），Win: `taskkill /T /F`；POSIX: SIGTERM；所有退出路径都会销毁托盘图标。
- **关机确认弹窗**：列出当前已开启的 DSH 进程，按「本端启动 / 外部启动 × 本地 / 远程」四象限标注（本地含 Windows 与 WSL，远程指自定义远程端点），每行带复选框，只有勾选且持有进程句柄（killable）的进程会被结束；远程服务仅展示。关闭 SSH 隧道后，远端服务继续运行。弹窗内置默认折叠的「设置」面板，四个象限的默认勾选策略持久化到 `userData/shutdown-prefs.json`（改动即时保存）；「默认勾选本端启动的本地DSH进程」默认开启。
- **壳设置唯一入口**：壳自身设置（关闭提示开关、四个关机默认勾选象限）集中在「桌面端配置」页的「关机」分区编辑，经白名单校验与状态快照回推，保存失败自动回弹；不弹窗、不新开设置窗口。
- **不使用系统弹窗**：项目层面禁止 Electron 原生 `dialog`（main.js 已移除导入）；端口冲突、强制启动、停止/复用确认、关机与关闭提示等全部使用壳自绘确认卡片（menu.html 拉伸卡片 + `confirm-button` IPC，支持可选复选框，返回按钮下标）。自测守卫会在 main.js 重新出现任何 `dialog.show*` 调用或导入时失败。
- **桌面端配置**默认打开「启动」。即使 DSH Web 离线，仍可访问「外观」「关机」「更新日志」和「关于」。连接配置保存在 `userData/endpoints.json`，默认页面保存在 `userData/startup.json`。
- **启动设置与首次环境选择**：「默认页面」列出桌面端配置、Windows、WSL 和每个已添加的链接或 SSH 连接。点击卡片后自动保存，下次启动时生效。改名不会改变默认选择。删除默认连接后，Pure 会恢复到桌面端配置。Windows 与 WSL 各有独立的编辑弹窗，分别设置本机启动命令和 Linux 可执行文件路径。每次进入「启动」时，Pure 只检测各个 DSH Web 连接是否可用。可在连接详情中启动、关闭或重启本机和 WSL 服务。远程连接仅支持访问，外部启动的服务须先核验进程身份，无法核验时请在原终端管理。「在Pure中打开」和「在浏览器中打开」都使用当前选中的连接，不会改变默认启动页。Windows 检测到 WSL 且尚未保存偏好时，首次显示 Windows / WSL /「暂不选择」；选择环境会保存并立即打开，选择「暂不选择」本次进入 Windows 但不保存偏好，下次启动仍会询问。已保存偏好不重复询问；保存的 WSL 不可用时回到桌面端配置页并保留设置。
- **启动流程与进度**：桌面壳先完成加载，随后对 DSH 做真实检测、启动与认证，最后加载 DSH 网页。启动覆盖层按 `checking`、`starting`、`authenticating`、`loading` 阶段显示状态；这些阶段不是网页加载的真实百分比。网页以 `did-finish-load` 作为加载完成边界，超过 30 秒则进入错误引导并提供重试。
- **桌面更新日志**：更新日志内容从 GitHub 仓库 `main` 分支的 `CHANGELOG.md` / `CHANGELOG.en.md` 读取，不由 `main.js` 手工硬编码。中文 / English 按钮用于切换语言，默认显示中文；读取失败时显示提示并提供重试。
- **更新日志展示**：应用隐藏首个版本之前的介绍内容；最新版本默认展开，其余版本默认折叠。中英文日志使用共享格式解析器，可通过 `npm run check:changelog` 检查版本标题、条目续行、双语日期、语义版本倒序唯一性和日期合法性。格式规则见 [CHANGELOG_FORMAT](./CHANGELOG_FORMAT.md)。
- **更新日志缓存**：中文和 English 日志分别持久缓存于 `userData/changelog-cache`。打开页面时先读取本地缓存，再在后台带上缓存的 ETag / Last-Modified 发起条件请求；GitHub 返回 `304` 时将缓存标记为已验证。网络不可用等情况下继续显示旧缓存，并明确提示这是未验证的内容。更新可见时间仍受网络与 CDN 影响，不保证 GitHub 提交后立即同步。
- **远程端点 Token**：自定义远程端点使用独立的 password 类型 Token 输入，也接受含 `token` 参数的完整 URL。编辑时未改动同源地址可保留凭据；可输入新 Token 替换，或明确清除；更换 origin 时不会默认沿用旧 Token。Token 通过 Electron safeStorage 加密保存，不进入 Pure 状态快照；“在浏览器中打开”由主进程还原带 Token 的运行时 URL。若旧 URL 含明文 Token，初始化会尝试原子加密迁移；加密或写入失败时保留原文件，因此不能保证所有旧明文立即消失。加密不可用时拒绝保存新 Token；解密失败保留原加密凭据，并可重新输入或明确清除。
- **复用的服务不归壳管**：复用了已有 `dsh web` 时，壳不持有它的进程句柄，退出时不会杀它（避免误杀你手动启动的实例）。
- **dsh web 意外退出 / 掉线**（仅自己拉起的实例）：**停留在该端点自己的路由层状态页**（已断开 / 加载失败组件，WSL 端点为三步引导页的状态原位刷新），不再跳转到「桌面端配置」页；标题栏同步提示原因，可从该页直接重试 / 重启（重启期间的退出被识别为有意行为，不退出应用）。仅用户主动操作（「页面」菜单选桌面端配置、编辑 / 重置端点设置）才切回设置页。
- **服务器菜单操作范围**：服务器菜单新增“关闭 dsh 服务器”；“重启 dsh 服务器”“关闭 dsh 服务器”和“在系统浏览器中打开”附当前页面名称。关闭/重启仅在当前页存在可验证的壳自有子进程或严格匹配的 Windows 恢复候选时启用；Pure 配置页三项服务器操作无后缀且禁用，custom 远程端点的关闭/重启带当前页面名称但禁用。操作失败不会标记为已断开，也不会广泛杀掉壳、远程端点或其他系统服务；custom 远程端点不由本壳管理进程。
- **断开后的页面状态**：dsh 断开后停留在当前端点的已断开/错误页，等待用户显式重试；壳不退出，也不自动重连。
- **WSL 引导页检测纪律**：点击 WSL 页 = 进入路由层「加载中」并运行**首次检测**，检测完成才自动落到卡住的步骤；后台周期检测（60s）**不会移动用户正在阅读的步骤**，只原位刷新各步的状态行 / 底部状态栏；仅点击「我已安装，重新检测」（手动检测）或一键安装完成后的自动复检才会重新落步。
- **WSL 发行版信息与检测失败**：界面显示的发行版信息取自发行版 `/etc/os-release` 中真实的 `PRETTY_NAME` / 版本；注册名 `Ubuntu` 本身不代表发行版版本。`wsl --list --verbose` 的 `VERSION` 表示 WSL 1 或 WSL 2。检测失败会保留错误信息，不再一律归类为未安装，以便排查权限、服务异常或超时；这不是对所有机器上的 WSL 问题已解决的保证。
- **Windows 本机启动失败引导**：分别检测外部 Node.js/npm、DSH 与启动连接，按三步引导处理。Node 一键安装通过 winget 执行 `OpenJS.NodeJS.LTS`；找不到 winget 时提示从 nodejs.org 手动安装 LTS。DSH 一键安装执行 `npm install -g @deepseek-ai/dsh`。安装均仅由用户点击触发；页面支持复制手动命令、重新检测，并显示进度与失败信息。Windows 与 WSL 的底部动作统一为“我已安装/启动，重新检测”，且只在实测就绪后变为禁用的“已安装/已启动”；平台安装命令仍保持各自差异。
- **Windows 手动 DSH 认证**：当本机 DSH 需要认证时，引导支持输入完整本机认证 URL，或只输入 Token 后连接；Token 仅保留在内存中，不以明文保存。该状态下自动启动为强制启动，执行前需要二次确认停止现有 DSH 并重启；仅当 DSH 进程身份校验通过时才允许操作，未知端口占用会被拒绝。普通连接状态不受此规则改变。
- **Windows 本机手动复用认证实例**：复用需要认证的本机 DSH 时，标题栏状态默认以 `***` 脱敏，悬停才显示完整 URL/token；Pure 配置页不展示 Token。关闭或重启复用实例前必须二次确认，默认取消；操作前重新核对监听进程身份，未知占用或身份变化都会被拒绝。这些操作不用于管理任意远程进程。
- **新版 DSH 启动握手**：兼容 dsh 在 stdout 输出 token URL、再通过 303 + cookie 完成认证的流程；启动后可立即识别就绪，避免误等 120 秒后终止。`--verbose` 转发日志时会脱敏 token；开发测试包含 HTTP 回归测试桩。
- **Windows token 恢复**：新版 token DSH 启动成功后，使用 Windows safeStorage/DPAPI 加密保存最小恢复凭据。桌面进程异常退出但 dsh web 遗留时，下次启动先核验端口监听进程身份（含 `--port 0` 动态端口），再严格验证 token 的 303/cookie 握手，成功后自动复用；后续健康检查与会话复用也走同一握手。正常退出只终止仍匹配恢复记录的进程，且确认成功后才清理凭据；子进程异常退出清理恢复记录。明确的 DSH 401 快速失败，不进行多轮 grace 等待；陌生 401 不当作 DSH。其他终端手动启动且本应用从未拿到 token 的实例无法自动获取 token，需使用终端打印的完整 URL。
- **恢复凭据失效自愈**：恢复凭据无法通过验证时（例如端口监听进程已无法验证为旧 DSH），不再停留在「无法验证」引导页：先用端口属主核验加命令行 DSH 特征（含无 `--port` 参数的裸 `web` 进程）确认占用者确为旧 DSH，确认后才结束它、等待端口释放（最长 8 秒）并自动启动新实例；无法确认身份则维持原引导，不会触碰未核验或陌生的监听进程。
- **自测**：`npm run selftest` 验证端口策略辅助函数（空闲/占用探测、占用进程 PID + 名称识别；使用 3987 测试端口，不碰 3080）。
- **测试桩（开发用，不随包发布）**：`tools/fake-dsh.js` / `fake-dsh.cmd` 模拟 `dsh web`（解析 `web --no-open --port N`、打印与真实 dsh 一致的 URL 行、伺服一个「测试桩」页面），`tools/dummy-server.js` 模拟端口占用假服务。配合 `npm start -- --port=3987 --dsh=tools\fake-dsh.cmd` 可在不触碰真实 dsh 数据的情况下验证拉起 / 冲突全流程。

## 远程连接

在「启动」的 DSH Web 连接区点击「添加」，也可编辑现有远程连接。

### 选择连接方式

有 DSH Web 地址时，选择「链接模式」并粘贴链接。如果链接中带有 Token，地址栏保留完整链接，勾选「设置Token」即可查看自动填入的值。

通过 SSH 连接时，请先在远端启动 DSH Web。Pure 会在连接时通过 SSH 运行只读脚本，检测远端 DSH 的安装情况、Web 服务运行状态和监听端口。检测结果显示在「启动」页。

### 应该修改哪个端口？

| 设置项 | 默认行为 | 适用场景 |
| --- | --- | --- |
| SSH 端口 | 使用系统 OpenSSH 配置 | SSH 服务使用其他端口 |
| 设置DSH端口 | 自动检测远端监听端口，未发现时尝试 `3080` | 远端运行多个实例，或限制检测脚本执行 |
| 设置本地转发端口 | 从 `51230` 起分配可用端口，每条连接单独保存 | 固定端口被占用，或希望指定本机访问地址 |

例如，远端 DSH 监听 `39666`，Pure 分配的本地端口为 `51230`，本机就通过 `http://127.0.0.1:51230/` 访问。要更改本地端口，打开「编辑」，勾选「设置本地转发端口」，填写 1 到 65535 之间的可用端口。取消勾选并保存即可恢复自动分配。保存后请重新连接。更改本地访问地址后，DSH 可能要求重新登录。

### 登录与排错

- Windows 会从 `%USERPROFILE%\.ssh\config` 和 `%ProgramData%\ssh\ssh_config` 列出直接声明的 Host 别名。选择别名后会填入名称、主机地址、用户名和 SSH 端口，并保留别名以应用密钥和跳板机配置。其中任一项与配置不一致时，下拉框会回到「选择主机」，保存时使用表单里的实际连接信息。通过 Include 引入的别名可以手动输入。请先在终端验证主机密钥。若 OpenSSH 要求输入密码，Pure 会弹窗询问。检测和建隧道时，同一账号的登录密码仅在本次连接过程中复用，不写入配置。取消输入会中止连接。
- 点击「在Pure中打开」或「在浏览器中打开」时建立隧道。未填写 Token 时可直接进入新版 DSH Web 的登录页。远端仅返回文字认证提示或拒绝已保存的 Token 时，Pure 在当前连接页提供 Token 输入框与「重新连接」按钮，验证成功后加密保存。进入设置不会主动登录 SSH。浏览器访问期间需保持 Pure 运行。「断开隧道」、保存编辑、删除连接或退出 Pure 会关闭隧道，远端 DSH 服务继续运行。

## 从源码运行（开发者 / macOS·Linux 用户）

开发 Pure 需要 Node.js ≥ 22.12.0。运行当前 DSH 还需要满足其独立的版本要求，建议使用 Node.js 26 LTS（≥ 26.13.1）。

```bash
git clone https://github.com/WJBFks/dsh-desktop-pure.git
cd dsh-desktop-pure
npm ci               # 按锁文件安装依赖。首次运行 Electron 时可能下载二进制
npm start            # 启动壳
npm run dev          # 同上 + 转发 dsh web 日志到终端（--verbose）
npm run selftest     # 端口策略自测（用 3987 测试端口，不碰 3080）
```

> Electron 下载受阻时（国内网络常见），先设置镜像再安装：
> PowerShell：`$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"`
> CMD：`set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`

### 兼容性测试

运行 `npm test` 检查端口、旧版纯文本 401、新版 HTML 登录页、认证跳转、Windows 和 WSL 引导及桌面交互。运行 `npm run check:changelog` 核对中英文更新日志。

`npm run test:compat` 需要图形桌面和已全局安装的 `@deepseek-ai/dsh`。测试在临时目录设置独立的 `DSH_HOME`，启动随机端口，验证有效及失效 Token，随后用隐藏的 Electron 窗口加载安装引导和真实 WebUI。测试结束后关闭测试进程并清理临时目录。测试不调用模型，不验证插件或实际 WSL 安装。

也可以把多个已安装的 DSH 包目录作为参数。以下命令不改动全局 DSH。在更新版本时，请先核对 npm 的 `latest`、`next`、`alpha` 标签和 Node.js 要求。

```bash
npm view @deepseek-ai/dsh dist-tags engines
npm install --prefix .npm-cache/rc @deepseek-ai/dsh@0.3.0-rc.4
npm install --prefix .npm-cache/next @deepseek-ai/dsh@0.3.0-rc.5
npm install --prefix .npm-cache/alpha @deepseek-ai/dsh@0.4.0-alpha.1
npm run test:compat -- .npm-cache/rc/node_modules/@deepseek-ai/dsh .npm-cache/next/node_modules/@deepseek-ai/dsh .npm-cache/alpha/node_modules/@deepseek-ai/dsh
```

### 命令行配置

| 参数 | 环境变量 | 说明 | 默认 |
| --- | --- | --- | --- |
| `--port=<n>` | `DSH_DESKTOP_PORT` | `dsh web` 监听端口（`0` = 系统分配） | `3080` |
| `--url=<url>` | `DSH_DESKTOP_URL` | 将该地址加入连接列表 | 无 |
| `--dsh=<path>` | `DSH_DESKTOP_DSH` | `dsh` 可执行文件的完整路径 | `dsh`（走 PATH） |
| `--verbose` | `DSH_DESKTOP_VERBOSE=1` | 转发 dsh 日志到终端（token 脱敏） | 关 |

示例：`npm start -- --port=8080`、`npm start -- --url=http://127.0.0.1:3080`

> 注：早期未正式命名时，仓库与环境变量前缀曾分别用 `dsh-electron` / `DSH_ELECTRON_*`；现已统一为 *DSH Desktop Pure* / `DSH_DESKTOP_*`。为兼容旧配置，`DSH_ELECTRON_*` 仍会被识别（新前缀优先）。

## 升级 DSH

```bash
npm update -g @deepseek-ai/dsh
# 重启 DSH Desktop Pure 即可 —— 壳无需重新打包
```

若某次 DSH 升级改变了页面结构、导致端口探测误判，控制台会打印 `[port-probe]` 警告并指向 `port-probe.js` 的 `HARNESS_MARKERS` 数组——按提示补充新标记即可。该降级路径保证应用**不会崩溃**，最坏表现为「把 Harness 误判为端口占用」并给出冲突弹窗。

## 安全说明

- 渲染进程保持 `sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`，与普通浏览器标签同级；
- 窗口内允许访问 HTTP(S) 回环地址和已注册的连接主机，其他外部链接交给系统浏览器打开。
- Harness 的 `/api` 仍由 `dsh web` 服务端的 browser-trust 栅栏（Host / Sec-Fetch-Site / Origin 校验）把关；
- 请勿为「加功能」放宽上述渲染进程设置——那会重新打开本地 RCE 攻击面，也违背本项目的套壳定位。

## 目录结构

```
dsh-desktop-pure/
├── main.js              # 主进程：端口策略 / spawn·复用 / 标题栏·菜单·托盘 / 主题 / 生命周期
├── port-probe.js        # 纯 Node 端口探测 + 占用进程识别（无 Electron 依赖，可独立自测）
├── titlebar.html        # 壳自有：单行标题栏（DSH 图标切换菜单 + 状态点 + 菜单按钮 + 浏览器打开 + 窗口控制 + 拖拽区）
├── menu.html            # 壳自有：下拉菜单（固定位置弹出、hover 切换、主题感知）
├── router.html          # 连接状态与启动引导
├── ssh-tunnel.js        # OpenSSH 配置、远端检测与端口转发
├── ssh-auth.js          # SSH 密码弹窗通信
├── pure.html            # 壳自有：内置 DSH Desktop Pure 页（独立于 dsh web，主题感知，参考 DSH 设置页）
├── preload.js           # DSH Web 和引导页通信
├── purepreload.js       # 桌面端配置页通信
├── titlepreload.js      # 标题栏 preload：状态/最大化订阅 + 菜单/窗口控制 IPC
├── menupreload.js       # 菜单 preload：菜单数据订阅 + 动作回传
├── build/               # 图标：icon-256.png / icon.ico（深色）、icon-white-*（备用）
├── assets/              # dsh-whale.svg 官方鲸鱼 logo 素材
├── tools/               # make-icon.js（图标生成）/ selftest-port.js（端口自测）/ selftest-startup.js（启动回归自测）/ selftest-startup-preferences.js、selftest-startup-settings-ui.js（启动设置自测）/ selftest-remote-token.js、selftest-remote-token-ui.js（远程 Token 自测）/ fake-dsh.*（测试桩）
├── .dsh/skills/         # 项目 skill（agent 自动发现）：dsh-electron-dev（开发工作流）、electron-webcontentsview（多视图编排）
├── docs/
│   ├── DETAILS.md       # 本文件（中文）
│   ├── DETAILS.en.md    # 英文版
│   └── PITFALLS.md      # 踩坑指南（现象→根因→规避→修复，供人与 agent 查阅）
├── AGENTS.md            # 仓库协作规范（硬性约束 / 验证惯例 / 工作守则，供人与 agent 遵守）
├── CHANGELOG.md         # 更新日志（中文，默认）
├── CHANGELOG.en.md      # 更新日志（English）
├── LICENSE              # MIT
├── README.md            # 中文 README
└── README.en.md         # English README
```

## 打包发布（Windows）

Windows x64 构建使用 .NET Framework 自带的 C# 编译器生成 `pure-askpass.exe`，供 OpenSSH 请求密码时使用。`dist` 下的安装包包含该助手，DSH 仍需独立安装。

```bash
npm ci
npm test
npm run check:changelog
npm run test:compat
npx electron-builder --win nsis --x64 --publish never
```
