# 架构决策记录（Architecture Decision Records）

本文档记录 **TokPulse（脉刻）** 从立项之初敲定的核心技术与产品决策，用于向后续维护者说明“为什么这样设计”而非仅仅“现状是什么”。

---

## ADR-001：统一采用 Tauri 2（Rust + React 19 + TypeScript）跨 macOS 与 Windows

- **背景**：原始 `tokei` 项目针对 macOS 与 Windows 维护不同的交互形态；我们希望新软件同时原生支持 macOS 和 Windows，拥有统一的高颜值交互体验且包体积轻量、内存可控。
- **决策**：使用 **Tauri 2** 作为唯一桌面框架（Rust 原生后端 + React 19 + TypeScript 前端）。
- **收益与代价**：
  - 一套前端 UI 与状态机即可同时覆盖双平台，避免维护两套差异化 UI；
  - WebView2（Windows）与 WKWebView（macOS）相比 Electron 大幅降低内存占用与安装包体积；
  - 需借助 `macOSPrivateApi` 处理 macOS 透明无边框置顶窗及跨 Space 展示。

## ADR-002：以“桌面贴边悬浮迷你胶囊（HUD）”为核心交互载体

- **背景**：用户在 macOS 日常开启大量软件时，顶部状态栏图标极易被系统刘海或其它应用挤到不可见区域，依赖“点击顶部状态栏图标看额度”的核心痛点无法解决。
- **决策**：将 **独立于菜单栏之外的桌面悬浮胶囊（`hud` 窗口）** 作为第一优先级交互界面（支持自由拖拽、24px 左/右/顶边缘磁吸、空闲 550ms 自动半隐 Peek、滚轮切工具、`tok/s` Sparkline、低额度红光脉动与跨 Space 驻留），辅以全局快捷键（`Ctrl/Cmd+Shift+T` / `H`）与可选系统托盘。
- **后果**：主面板默认可按需隐藏，日常只需扫视屏幕边缘胶囊即可感知工具负载与额度预警，不再受系统顶栏拥挤限制。

## ADR-003：Rust 托管常驻 Python JSON-RPC 守护进程 + `notify` 文件监听

- **背景**：每次刷新冷启动 Python 执行 `usage.30s.py` 存在明显的解释器启动与模块导入延迟；若简单缩短轮询周期又会造成 CPU 与磁盘空转。
- **决策**：引入常驻 [`collector/daemon.py`](../collector/daemon.py)（启动时预加载 `usage.30s.py`，通过行分隔 JSON-RPC 通信），配合 [`src-tauri/src/watcher.rs`](../src-tauri/src/watcher.rs) 使用 Rust `notify` 递归监听 AI 工具日志目录并做 1.8 秒防抖推送。
- **原因与取舍**：相比直接从头用 Rust 重写全部 33 款工具的复杂日志与鉴权解析，保留成熟 Python 采集器并通过常驻热进程消除启动开销，在兼顾高正确性与交付速度的同时把热刷新耗时压到数十毫秒级；待稳定后可渐进将高频工具迁往 Rust。

## ADR-004：Leader / Follower 双窗口与 Rust 内存快照共享

- **背景**：软件同时存在完整主面板（`panel`）和桌面悬浮胶囊（`hud`）两个独立 WebView 上下文，若各自独立启动采集会导致双倍扫描开销与状态不一致。
- **决策**：确立 `panel` 为唯一采集与写配置入口（Leader），通过 [`src-tauri/src/snapshot.rs`](../src-tauri/src/snapshot.rs) 维护带单调递增 `revision` 的 `SnapshotStore`，仅向 `hud` 推送轻量状态快照；`hud`（Follower）只读渲染，手动刷新通过 `request_usage_refresh` 转发给 `panel`。
- **安全性收益**：`run_collector`、`run_collector_raw`、`publish_usage_snapshot` 在 Rust 层校验调用窗口必须为 `panel`，防止不可信入口越权触发采集。

## ADR-005：采集状态沿用 `~/.tokei/`，App 偏好独立写入 `~/.tokpulse/`，密钥进 OS 凭据库

- **背景**：既希望与底层采集器及老用户的配置/历史缓存平滑兼容，又不能将 TokPulse 特有的悬浮窗坐标、贴边状态和快捷键污染旧配置，更不能明文保存 API Key。
- **决策**：
  - `usage.30s.py` 相关配置、历史曲线与 preview 缓存沿用 `~/.tokei/`；
  - TokPulse 窗口/胶囊配置（`hud.json`）独立存放于 `~/.tokpulse/`；
  - Sub2API、z.ai / GLM、MiniMax 密钥存入系统原生 Keyring（Service 名 `com.tokpulse.app.provider-api-key`），`--local-only` 模式绝不读取或注入凭据。

## ADR-006：彻底移除远程遥测，保留 MIT 协议与上游致谢

- **背景**：桌面开发者工具需要读取大量本机 AI 会话日志，用户对数据外传高度敏感。
- **决策**：彻底移除上游 `ActivityReporter` 心跳上报逻辑，定位为 **Zero Telemetry** 纯本地优先工具；同时严格遵循 MIT License 保留对 `cclank/tokei` 的上游版权声明与致谢。

## ADR-007：v0.1.0 范围克制（MVP 聚焦核心遥测与悬浮交互）

- **决策**：v0.1.0 完整交付 33 款工具卡片、实时速度与费用、6 档时间范围、Analytics 热力图/模型/项目面板、7 天额度历史、项目足迹、PNG 分享图与悬浮胶囊；将 **久坐提醒**、**Wrapped 年度总结** 与 **多设备 Git Sync** 明确延后至后续迭代，避免首版过度膨胀。

## ADR-008：双轨应用内自动更新（Tauri Signed Updater + GitHub Releases Fallback）

- **背景**：桌面客户端需要便捷的版本升级体验，但本地开发环境、未签名测试构建或某些网络环境下 `latest.json` 可能不可用。
- **决策**：引入 `tauri-plugin-updater` + `tauri-plugin-process`，将 Ed25519 公钥写入 `tauri.conf.json`、私钥托管于 GitHub Actions Secrets（通过 [`scripts/generate-latest-json.py`](../scripts/generate-latest-json.py) 在发版时自动生成签名清单），同时在 [`src/lib/updater.tsx`](../src/lib/updater.tsx) 内置 GitHub Releases API 兜底检测与一键下载。
- **收益**：正式签名版可享零感下载+重启覆盖更新；开发期与非签名包依然具备版本提醒与直达下载体验。

## ADR-009：精密脉动仪（Precision Telemetry Studio）视觉体系重构

- **背景**：初版延续了 Tokei 的顶部导航+底层渐变边框卡片布局，视觉辨识度不足。
- **决策**：重构为左导航 Rail + 顶部「实时脉搏示波主舞台」+ 「卡片 / 信号表」双视图 + 一键隐私脱敏，统一采用哑光炭岩深色（`#0E1013` / `#161A20`）与精密陶瓷浅色（`#ECEEF2` / `#F8F9FB`）配青碧信号色 `#2DD4BF`，将品牌色收敛为左侧 3px 细信号条与刻度水位条。
- **收益**：在视觉上与 Tokei 彻底拉开差距，同时新增高密度信号巡检表与截图防泄漏隐私开关，更贴合专业遥测仪表定位。

## ADR-010：macOS 回归纯菜单栏形态（Accessory 无 Dock + 菜单栏数字），Windows 维持托盘 + HUD

- **背景**：用户期望 macOS 端体验贴近上游 Tokei（顶部菜单栏常驻读数），而当前实现只能通过托盘图标开关独立主面板窗口；同时 ADR-002 的刘海遮挡顾虑依然成立。
- **决策**：macOS 采用 `ActivationPolicy::Accessory`（无 Dock 图标）、启动不自动弹面板，通过托盘 `set_title` 在菜单栏图标右侧展示紧凑读数（复用「额度百分比 / Token 用量」设置，最多两个指标）；保留 HUD 胶囊作为常驻可视化。Windows 系统托盘不支持图标旁常驻文字（Tauri `set_title` 在 Windows 为 no-op），维持 tooltip 明细 + 左键开面板 + HUD 胶囊的组合。
- **收益**：macOS 获得与 Tokei 一致的菜单栏读数习惯，Windows 保持平台原生交互；HUD 不删除，ADR-002 的核心价值（不被刘海遮挡的一眼可见性）仍然成立。

## ADR-011：v0.2.0 跨平台状态栏紧凑弹层、跨桌面常驻与 Rust 零 CORS 自动更新

- **背景**：v0.1.0 实机暴露多类痛点：HUD 在 macOS 切 Space/全屏后丢失（`hud` 以 `visible: true` 先映射为普通 `NSWindow` 再调用 `window.show()`，且 Windows 缺少 `WS_EX_TOOLWINDOW` 跨虚拟桌面支持）；点击菜单栏/托盘直接弹出 1040×760 大主面板显得臃肿；WebView `fetch(latest.json)` 因 GitHub 302 重定向无 CORS 响应头必败而触发 GitHub API 403 限流；透明度滑块作用域失效；`Shift+T` 快捷键不顺手。
- **决策**：
  - **三窗口分层（`panel` + `popover` + `hud`）**：新增独立 `popover` 紧凑弹层（`660×720` 无边框透明窗，含 6 档时间范围 Tab、双列工具卡片与底部快捷栏），点击菜单栏/托盘图标按 `tray_rect` 与屏幕 WorkArea 自动定位弹出（macOS 菜单栏下方 / Windows 任务栏上方），失焦自动收起（280ms 重开防抖）；完整 `panel` 恢复原生窗口装饰与常规多页面面板。
  - **跨桌面常驻（macOS + Windows）**：`hud` 在 `tauri.conf.json` 改为 `visible: false`，macOS 启动时在隐藏态先转为 `HudPanel` 并施加 `NSWindowStyleMask::NonactivatingPanel` + `PanelLevel::Status`（25）+ `CanJoinAllSpaces | FullScreenAuxiliary | IgnoresCycle`，显隐改用 `panel.show()`（`orderFrontRegardless`）与 `panel.hide()`（`popover` 同理使用 `PopoverPanel`，`level=26`）；Windows 对 `hud` 与 `popover` 施加 `WS_EX_TOOLWINDOW` 并移除 `WS_EX_APPWINDOW`，实现跨 Windows 虚拟桌面驻留与任务栏/Alt+Tab 隐身。
  - **macOS 模板托盘图标**：生成 44×44 纯白透明底 `tray-template.png` 并调用 `.icon_templated(...)` 自动适配深/浅菜单栏。
  - **Rust 侧 CORS-free 自动更新**：`tauri-plugin-updater` `check()` 返回 `null` 时直接判定 `upToDate`；当本地未签名包或缺失平台条目触发异常时，走 Rust `reqwest` Command `check_release_fallback` 请求静态 `latest.json`（绕过 WebView CORS 且支持系统代理），并增加每 4 小时后台周期性检查与托盘菜单“检查更新”直达。
  - **视觉与快捷键细节**：`--hud-shadow: none` 去外阴影；`--hud-surface` 移入 `.hud-stage` 与 `--hud-alpha` 同作用域；主面板默认快捷键改 `CommandOrControl+P` 并通过 `shortcuts_version` 一次性迁移。
- **收益**：macOS 与 Windows 均获得原生紧凑的状态栏/托盘弹层、真正跨桌面/全屏常驻的悬浮胶囊，以及稳定无 403/CORS 阻断的自动更新体验。

## ADR-012：v0.2.0 极简磨砂体验升级、双形态悬浮胶囊、4 分组设置与主动系统通知

- **背景**：完成跨桌面常驻与状态栏弹层基础架构后，从日常使用体验审视仍存在视觉层级过重（卡片内外嵌套边框较多）、状态栏弹层信息密度过大（`660px` 宽双列卡片）、悬浮胶囊占屏偏高（`408×88`）、设置页 33 个工具开关一次性铺开难找重点，以及缺少低额度/重置满血主动提醒等痛点。
- **决策**：
  - **状态栏弹层瘦身为 `468×680` 单列摘要优先**：采用渐进披露 `.pop-card`，首屏聚焦工具名称、核心用量、额度水位条与重置倒计时，点击就地展开完整详情，并加入可关闭的首次使用引导条与 `R` 刷新/`Esc` 隐藏快捷键。
  - **HUD 胶囊双形态与原生右键菜单**：默认切换为单行极简药丸（`308×52`，`minimal`），悬停时才渐显切换/锁位/展开按钮，保留双行仪表形态（`408×88`，`detailed`）；新增 `hud_show_context_menu` 在 macOS/Windows 原生右键直接切换形态、锁定、展开、开弹层或主面板。
  - **克制磨砂玻璃与跟随系统主题**：`index.html` 声明 `<meta name="color-scheme" content="light dark" />`，主题默认改为 `"system"`，减少嵌套盒框线并引入轻量磨砂玻璃（`backdrop-filter: blur`）统一面板、弹层与胶囊材质。
  - **常用工具星标置顶 + 4 分组设置页**：引入 `PINNED_TOOLS_KEY` 在主面板与弹层间同步星标置顶排序；设置页重构为 `常规与外观` / `胶囊与托盘` / `工具与额度` / `更新与诊断` 4 个键盘可导航 Tab，`AgentsSection` 自动把本机已检测到日志的工具提至顶部，其余工具收纳至带搜索框的原生 `<details>` 折叠区。
  - **主动额度系统通知（macOS + Windows）**：接入 `tauri-plugin-notification` 与 `send_os_notification`，配合纯状态机 [`src/lib/quotaAlertLogic.ts`](../src/lib/quotaAlertLogic.ts) 在首次采样静默建基后，于越过低额度阈值（按 5 分钟重置桶或 4 小时冷却去重）与重置满额（`>=95%`）时推送原生系统通知。
- **收益**：软件在首次上手、日常常驻轻量陪伴与主动防断档方面形成完整闭环，同时保持全部新增交互逻辑在 macOS 与 Windows 双端表现一致。
