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
