<h1 align="center">TokPulse 脉刻</h1>

<p align="center">
  <strong>跨平台 AI 编程助手 Token 用量、额度与输出速率桌面遥测面板 & 悬浮胶囊</strong><br>
  <sub>macOS &amp; Windows · 桌面贴边悬浮胶囊 · 常驻热采集引擎 · 零遥测隐私优先</sub>
</p>

<p align="center">
  <a href="README.md"><strong>简体中文</strong></a> ·
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-macOS%2013%2B%20%7C%20Windows%2010%2F11-0f172a?style=flat-square" alt="Platform" />
  <img src="https://img.shields.io/badge/Stack-Tauri%202%20%C2%B7%20React%2019%20%C2%B7%20Rust%20%C2%B7%20Python-0284c7?style=flat-square" alt="Stack" />
  <a href="https://github.com/LovelyYuumi/tokpulse/actions/workflows/release.yml"><img src="https://img.shields.io/github/actions/workflow/status/LovelyYuumi/tokpulse/release.yml?style=flat-square&label=CI" alt="CI Status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-10b981?style=flat-square" alt="License: MIT" /></a>
</p>

---

## 为什么做 TokPulse？

在 macOS 上同时开启大量常驻应用时，顶部菜单栏右侧空间非常紧张——仅依赖系统顶栏图标的监控工具很容易被刘海或其它图标挤出、遮挡，导致无法随时一眼看清当前的 Token 消耗、剩余额度和重置时间。

**TokPulse（脉刻）** 基于开源项目 [`cclank/tokei`](https://github.com/cclank/tokei) 的采集器与协议解析能力，使用统一的 **Tauri 2（Rust + React 19 + TypeScript）** 架构重新打造了面向 **macOS** 与 **Windows** 的新一代桌面客户端：

- 彻底摆脱顶栏遮挡：核心指标常驻桌面 **悬浮迷你胶囊（HUD）**，在 macOS 上支持跨所有桌面空间（All Spaces）显示。
- 更低延迟与资源占用：用 **Rust 托管常驻 Python JSON-RPC 守护进程 + 原生文件系统监听（`notify`）** 取代频繁冷启动，热刷新耗时大幅降低。
- 更现代的桌面交互与双色视觉：默认黑曜石暗色玻璃拟态风格（支持浅色与跟随系统），配合全局快捷键随时呼出完整面板。

---

## 核心特性

### 1. 悬浮贴边迷你胶囊（Floating Mini Capsule HUD）
- **永不被菜单栏遮挡**：独立于系统顶栏之外的透明置顶浮窗，macOS（`NSPanel`）与 Windows（`WS_EX_TOOLWINDOW`）均支持**跨所有桌面空间与全屏应用常驻显示**；胶囊无外阴影、克制磨砂玻璃 + 1px 描边，透明度可在设置中调节。
- **自由拖放、桌面固定与边缘磁吸**：默认可自由放置在桌面任意位置并记住坐标；点击胶囊图钉或设置开关即可锁定在当前桌面位置（防误触且不触发贴边）；拖动到屏幕左、右、上边缘（14px 逻辑阈值内）则自动吸附对齐。
- **空闲自动半隐（Auto-Peek）**：贴边状态下鼠标离开 550ms 后自动收缩为细窄感应条（侧边 `28×52`/`28×88`，顶部 `112×28`），悬停即平滑展开。
- **双形态 + 原生右键菜单**：
  - 默认**极简单行胶囊**（`380×52`）：一眼读取状态灯、工具与额度窗口、剩余 %、重置倒计时与今日 Token/费用（随设置「胶囊右侧芯片指标」实时切换），悬停即平滑切换为快捷操作钮；
  - **双行精密仪表**（`408×88`）：集成实时 `tok/s`、四分位刻度条、今日 Token/费用、迷你速率波形与 `‹ 页码 ›` 切换；右键胶囊即可通过原生菜单在两种形态间切换、固定位置、展开详情（`408×304`）、打开状态栏弹层或主面板。
  - 鼠标滚轮或点击 `‹ / ›` 逐个遍历活跃额度窗口（如 `Codex 5h/周`、`Antigravity Gemini 周/5h`、`Claude/GPT 周/5h`），剩余额度低于阈值时呈现红色脉动告警。

### 2. 全局快捷键、状态栏弹层与系统通知
- **全局快捷键**（可在设置页自定义，即时生效）：
  - `Ctrl/Cmd + P`：呼出 / 收起 **状态栏 / 托盘紧凑弹层**
  - `Ctrl/Cmd + Shift + H`：显示 / 隐藏悬浮胶囊
- **macOS 菜单栏常驻读数 & Antigravity 支持**：应用以纯菜单栏形态运行（无 Dock 图标、启动不弹窗），菜单栏白色模板图标右侧可直接显示 Claude、Codex、Antigravity（Gemini 5h/周 & 3P 5h/周）、Kimi、Grok 的额度百分比或 Token 用量；Windows 上悬停托盘图标查看完整明细。
- **468×680 紧凑状态栏弹层**：点击菜单栏/托盘图标或按 `Ctrl/Cmd + P` 即在菜单栏/任务栏锚点附近弹出单列磨砂弹层（点击外部自动收起、`Esc` 隐藏、`R` 立即刷新）；支持**星标常用工具置顶并直接展开详情**、6 档时间范围切换与顶部极简纯图标操作区。
- **主动桌面系统通知（macOS & Windows）**：在工具额度跨过低额阈值或重置恢复满额（`>=95%`）时发送原生系统通知提醒。

### 3. 常驻热采集引擎（Warm Collector + FS Watcher）
- **常驻 JSON-RPC Worker**（[`collector/daemon.py`](collector/daemon.py)）：启动后在内存中预加载 [`collector/usage.30s.py`](collector/usage.30s.py)，避免每次刷新重复冷启动 Python 解释器；异常退出时自动重启恢复，并支持冷启动降级兜底。
- **原生文件监听**：Rust `notify` 递归监听常见 AI 工具本地日志/会话目录，变更后 1.8 秒防抖触发面板无感增量刷新。
- **单源快照共享**：主窗口（`panel`）作为唯一采集源，通过 Rust 内存快照（`SnapshotStore`）向 `hud` 窗口推送 `tokpulse://usage-state` 事件，零重复计算。

### 4. 精密脉动仪（Precision Telemetry Studio）专属交互界面
- **左侧精密导航 Rail + 实时脉搏主舞台**：深炭石板哑光分层暗色（以及精密陶瓷浅色模式），顶部内置实时 `tok/s` 示波波形、6 档时间范围（今日 / 昨日 / 本周 / 上周 / 本月 / 本年）、汇总用量与胶囊开关；左下角 2×2 带文字快捷操作区（隐私脱敏 / 防休眠 / 分享图 / 刷新）与全局即时悬浮提示。
- **卡片 / 信号表双视图 + 内置使用指南**：每张工具卡片采用左边缘细信号条与刻度水位条重构，一键切换「卡片」网格与高密度「信号表」（点击行内展开完整明细），并在侧边栏内置双语「使用指南」速查页。
- **分析视图**：模型分布、供应商模型用量、项目维度统计与全年贡献热力图；7 天额度历史曲线；项目足迹；一键生成 TokPulse PNG 分享图。
- **双语 & 双主题**：简体中文 / English 实时切换，深色 / 浅色 / 跟随系统，等宽数字 `tabular-nums` 对齐。

### 5. 双轨应用内自动更新
- **签名热更新**：内置 `tauri-plugin-updater` + `tauri-plugin-process` 与 Ed25519 签名验证，检测到 GitHub Release 新版本时支持应用内下载进度条与一键重启安装。
- **GitHub Releases 兜底**：当签名清单不可用时自动回退至 GitHub Releases API 校验最新版本并打开对应平台安装包链接，支持启动静默检查与设置页手动检测。

### 6. 隐私优先 · 零遥测
- 所有日志解析均在本地完成，**已彻底移除上游的远程遥测心跳过报**。
- Sub2API、z.ai / GLM、MiniMax 的 API Key 仅存储在操作系统原生凭据库（Windows 凭据管理器 / macOS 钥匙串），仅在非 `--local-only` 采集时通过进程环境变量按需注入，不以明文写入普通配置文件。

---

## 支持的 33 款 AI 编程工具与平台

| 分类 | 支持工具 / 平台 |
| :--- | :--- |
| **主流编程智能体与 CLI** | Claude · Codex · Gemini / Antigravity · GitHub Copilot · OpenCode · Qwen Code · Devin · Hermes · Pi Coding Agent · Prime Agent |
| **AI IDE 与桌面工作台** | Cursor · Zed · Qoder Desktop · QoderWork · Qoder CLI · Qoder CN · WorkBuddy · WorkBuddy Intl. · CodeBuddy · Doubao Work · QwenWork（千问办公） |
| **国产 / 模型与生态工具** | DeepSeek Harness · Kimi Code · MiniMax Code · MiMoCode · Muse Code · Command Code · ZCode · OpenClaw |
| **额度聚合与模型供应商** | Sub2API · z.ai / GLM · Grok · Grok Bot |

---

## 下载与安装

### macOS（推荐：一行命令快速安装，macOS 13.0+，支持 Apple Silicon `arm64` / Intel `x86_64`）

```bash
curl -fsSL https://raw.githubusercontent.com/LovelyYuumi/tokpulse/main/scripts/install-macos.sh | bash
```

自动识别 Apple Silicon / Intel 架构，下载最新 Release 并校验 `codesign` 完整性、自动清除隔离标记，安装到 `/Applications/TokPulse.app` 并直接启动，**避免浏览器下载 DMG 触发“Apple 无法验证…”弹窗**。

<details>
<summary>更习惯手动下载 DMG？点此展开手动安装说明</summary>

1. 前往 [Releases](https://github.com/LovelyYuumi/tokpulse/releases) 下载对应芯片架构的 `.dmg` 安装镜像，打开后将 `TokPulse.app` 拖入「应用程序（Applications）」（DMG 内附带 `安装说明.txt`）。
2. **首次打开未公证应用说明**：从浏览器下载的 DMG 若触发“Apple 无法验证…”弹窗，可在终端执行一次：
   ```bash
   xattr -dr com.apple.quarantine /Applications/TokPulse.app
   ```
   或在「系统设置 → 隐私与安全性」底部点击「仍要打开」（后续通过应用内自动更新升级不会再次拦截）。

</details>

### Windows（Windows 10 / 11 x64）

1. 前往 [Releases](https://github.com/LovelyYuumi/tokpulse/releases) 下载 `TokPulse_*_x64-setup.exe`（NSIS 安装包，支持中文 / 英文安装向导，默认当前用户目录安装）。
2. 双击安装运行；安装版已内置嵌入式 Python 3.12 运行时与 `zstandard`、`cryptography` 依赖，无需手动配置 Python 环境。

> 如需查看历史版本或测试版构建产物，可前往 [Releases](https://github.com/LovelyYuumi/tokpulse/releases) 或 [GitHub Actions 构建记录](https://github.com/LovelyYuumi/tokpulse/actions/workflows/release.yml)。

---

## 日常使用与交互速查

| 操作 / 入口 | 说明 |
| :--- | :--- |
| 拖动悬浮胶囊非按钮区域 | 自由移动位置；靠近屏幕左/右/上边缘 36px 时自动磁吸贴边 |
| 鼠标移入已半隐的贴边条 | 自动展开回完整胶囊，悬停更久可打开迷你抽屉 |
| 胶囊上滚动鼠标滚轮 / 点切换按钮 | 在多个活跃工具间切换查看 |
| 悬停胶囊 → 点击“解除贴边” | 让贴边胶囊回到桌面自由悬浮状态 |
| `Ctrl/Cmd + P` | 全局切换状态栏弹层显隐（可在「设置 → 胶囊与托盘」修改） |
| `Ctrl/Cmd + Shift + H` | 全局切换悬浮胶囊显隐（可在「设置 → 胶囊与托盘」修改） |
| 右键主面板顶部 / 点击分享按钮 | 生成当前用量统计 PNG 分享图 |

### 本地数据与配置目录

- `~/.tokei/`：与 Python 采集脚本共享的运行目录（包含 `config.json`、`quota_history.json`、`quota_detail.json`、`windows-usage-preview.json` 及扫描缓存）。
- `~/.tokpulse/`：TokPulse 原生窗口与交互配置（如 `hud.json`，记录胶囊位置、贴边方向、自动半隐及全局快捷键）。

---

## 本地开发与打包构建

### 环境依赖
- **Node.js 22+** 与 **pnpm**
- **Python 3.9+**（Windows 打包需 Python 3.12 嵌入式运行时 + `zstandard` + `cryptography`）
- **Rust stable** 工具链
  - Windows：Visual Studio C++ Build Tools（MSVC + Windows SDK）与 WebView2 Runtime
  - macOS：Xcode Command Line Tools（`xcode-select --install`）

### 常用命令

```bash
pnpm install              # 安装前端依赖
pnpm dev                  # 仅前端浏览（Vite 开发服务器，连接本地 collector 中间件）
pnpm tauri dev            # 启动完整原生桌面应用（主面板 + 悬浮胶囊 + 托盘 + 常驻守护进程）

pnpm build                # TypeScript 类型检查 + i18n 守卫校验 + Vite 打包
pnpm check:i18n           # 单独检查未包裹的中文字符及 en.lproj key 一致性
pnpm test                 # 前端单测 (tests/*.test.mjs)
python -m unittest tests.test_daemon tests.test_updater_manifest -v  # Python Daemon 与清单测试
cargo test --manifest-path src-tauri/Cargo.toml --lib   # Rust 后端单元测试
```

### 构建安装包 & 自动发版
- **Windows NSIS**：将 Python 3.12 embeddable 及 `zstandard`、`cryptography` 放入 `src-tauri/python/`，执行 `pnpm tauri build --bundles nsis --config src-tauri/tauri.windows-bundle.conf.json`。
- **macOS DMG**：执行 `pnpm tauri build --bundles dmg`（默认使用 `ad-hoc` 完整 Bundle 签名；配置 `APPLE_SIGNING_IDENTITY` 等环境变量时可自动切换 Developer ID 签名与公证）。从浏览器下载未经公证的 DMG 首次打开如被 Gatekeeper 拦截，可执行一次：
  ```bash
  xattr -dr com.apple.quarantine /Applications/TokPulse.app
  ```
- **GitHub Actions 自动发版**：创建并推送 `v*` 格式的 Tag（例如 `git tag v0.2.5 && git push origin v0.2.5`）将触发 [`.github/workflows/release.yml`](.github/workflows/release.yml) 自动构建并发布 Release。

---

## 开发者与项目记忆文档

如果你打算二次开发或使用 AI Coding Agent 协作维护本仓库，建议先阅读：

- [AGENTS.md](AGENTS.md)：项目上下文记忆、硬性约束、45 个 Tauri IPC 命令 / 10 个事件契约、i18n 守卫与常见坑点清单。
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)：系统架构图、HUD 状态机、Python Daemon JSON-RPC 协议、三窗口数据流与打包流程。
- [docs/DECISIONS.md](docs/DECISIONS.md)：核心架构决策记录（ADR-001 ~ ADR-012）。

---

## 演进路线（Roadmap）

- **v0.1.0（已发布）**：跨平台 Tauri 2 双窗口桌面应用、贴边半隐悬浮胶囊、常驻热采集 Daemon + 原生文件监听、33 款工具支持、精密脉动仪界面、双轨应用内签名自动更新、零遥测与系统凭据库集成。
- **v0.2.0（已发布）**：三窗口协同（`468×680` 单列渐进披露状态栏弹层 + `Cmd/Ctrl+P` 唤出）、macOS `NSPanel` / Windows `WS_EX_TOOLWINDOW` 跨桌面全屏常驻、双形态极简/双行 HUD + 原生右键菜单、星标置顶直接展开详情、Antigravity 菜单栏/托盘额度开关、主动低额与满血恢复系统通知、4 分组设置页、Rust 零 CORS 更新兜底与全图标化「使用指南」。
- **v0.2.1（已发布）**：macOS Ad-hoc 完整 Bundle 签名与 CI `codesign --verify` 门禁、分享图原生 PNG 剪贴板写入修复、菜单栏/托盘图标自定义（6 种样式 / 6 种配色 / macOS 三档显示密度）、macOS Dock 避让贴边与原生鼠标坐标自动半隐看门狗、纯不透明无闪烁状态栏弹层、状态栏内嵌 `⌘P`/`Ctrl+P` 快捷提示，以及 macOS Python TLS CA 自动回退修复模型价格表核对。
- **v0.2.2（已发布）**：修复 Python 采集器写入 `__pycache__` 破坏 `.app` 签名完整性问题（全链路 `-B` / `PYTHONDONTWRITEBYTECODE=1`）、新增 macOS 一行终端零弹窗安装脚本（`scripts/install-macos.sh`），以及定制 DMG 镜像内附 `安装说明.txt`。
- **v0.2.3（已发布）**：悬浮胶囊极简单行模式常驻显示 TPS 速率（悬停与贴边自动半隐不再遮挡，宽度统一为 408px），默认菜单栏/托盘图标配色升级为青碧信号（`#2DD4BF → #38BDF8`，含启动首帧无闪白图标）。
- **v0.2.4（已发布）**：移除弹层与主面板底部的「未检测到本地数据」冗长列表；默认启用 Antigravity 周额度并按剩余百分比升序展示菜单栏读数与提示，全端统一取整钳位与过期窗口判定以消除菜单栏与弹窗百分比偏差。
- **v0.2.5（当前版本）**：修复「启动时自动检查更新」被 4 小时后台巡检冷却拦截的问题，每次冷启动延迟 3 秒稳定执行一次静默检查，后台运行仍保持 4 小时周期巡检。
- **后续规划（v0.3+）**：
  - macOS Apple 代码签名 / 公证流程；
  - 高频核心解析器（Claude / Codex / Gemini）增量迁移至原生 Rust，进一步压缩延迟与 CPU 占用；
  - 多设备安全同步、年度报告（Wrapped）与桌面健康提醒（久坐提醒）等可选增强功能。

---

## 致谢与开源协议

- **致谢**：TokPulse 的底层多工具日志解析器、模型定价目录与供应商额度查询逻辑基于开源项目 [**Tokei (`cclank/tokei`)**](https://github.com/cclank/tokei) 构建，在此向原作者及贡献者致以诚挚感谢。
- **开源协议**：本项目基于 **MIT License** 开源，详见 [LICENSE](LICENSE)。
