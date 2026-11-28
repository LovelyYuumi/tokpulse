# TokPulse（脉刻）系统架构说明

本文档梳理 TokPulse 的整体架构、双窗口数据流、悬浮胶囊状态机、常驻 Python JSON-RPC 协议、多屏几何定位与跨平台构建管线，用于指导长期维护与功能演进。

---

## 1. 系统总览与数据流

TokPulse 采用 **Rust Core（Tauri 2）+ 双 React WebView（`panel` & `hud`）+ 常驻 Python Collector Daemon** 三层协同架构：

```mermaid
flowchart LR
    Logs["本地 AI 工具日志 / 会话目录<br/>(.claude, .codex, .gemini ...)"] -->|"文件创建/修改"| Watcher["Rust FsWatcher<br/>watcher.rs (1.8s 防抖)"]
    APIs["云端额度接口<br/>(Sub2API / z.ai / MiniMax / Grok)"] --> CollectorScript["collector/usage.30s.py<br/>33 款工具解析与定价引擎"]
    Keyring["OS 凭据库<br/>Windows Credential / macOS Keychain"] -->|"按需注入 Env (--local-only 跳过)"| DaemonRs["Rust Daemon 管理器<br/>daemon.rs"]

    Watcher -->|"tokpulse://fs-activity"| Panel["主窗口 WebView (panel)<br/>UsageProvider · Leader"]
    Timer["定时轮询 (可见 20s / 后台 60s) + 托盘/快捷键"] --> Panel
    Panel -->|"invoke run_collector"| DaemonRs
    DaemonRs <-->|"stdin/stdout JSON-RPC"| PyDaemon["常驻 Python Worker<br/>collector/daemon.py"]
    PyDaemon --> CollectorScript

    Panel -->|"publish_usage_snapshot"| Snapshot["Rust 内存快照<br/>snapshot.rs (SnapshotStore)"]
    Snapshot -->|"tokpulse://usage-state"| HUD["悬浮胶囊 WebView (hud)<br/>HudCapsule · Follower"]
    Panel -->|"set_tray_tooltip"| Tray["系统托盘<br/>TrayIconBuilder"]
```

### 核心设计要点
1. **单源采集（Single-Source Collection）**：只有 `panel`（主窗口）有权执行 `run_collector` 并调用 `publish_usage_snapshot`（Rust 后端强制校检 `window.label() == "panel"`）。
2. **快照驱动订阅（Snapshot Subscription）**：`hud`（悬浮胶囊）以 `UsageProvider shared={true}` 运行，不直接启动 Python 采集，启动时调用 `get_usage_snapshot` 拉取基线快照，随后监听 `tokpulse://usage-state` 按 `revision` 递增去重更新；用户在胶囊点“刷新”时只调用 `request_usage_refresh` 通知 `panel` 采集。
3. **零远程遥测**：所有日志扫描与成本核算均在本机执行，不存在任何后台统计上报请求。

---

## 2. 启动与刷新生命周期

[`src/lib/store.tsx`](../src/lib/store.tsx) 与 [`src/lib/usagePreview.ts`](../src/lib/usagePreview.ts) 控制主面板的冷启体验与增量刷新策略：

1. **首屏秒开（Preview Cache Pass）**：应用首次启动读取 `~/.tokei/windows-usage-preview.json`，若缓存合法则先渲染上一次展示数据（标记为 `source: "cache"`），界面立即可交互。
2. **本地快速通道（Local-Only Pass）**：`initialUsage()` 先用 `--json --local-only` 执行纯本地日志扫描（跳过网络请求，在热 daemon 下仅几十毫秒），快速刷新本地 Token 与 `tok/s`。
3. **全量实时通道（Live Pass）**：再执行完整 `--json` 采集（包含需凭据或联网的 Provider 额度，且自动更新 `windows-usage-preview.json`）。
4. **后续自适应触发**：
   - 主面板可见时每 **20s** 轮询，隐藏到托盘后降频为 **60s**；
   - 文件监听 `tokpulse://fs-activity` 到达时立即去重补刷；
   - `tokpulse://panel-shown`、系统托盘“立即刷新”、胶囊刷新按钮均可触发单次并发合并刷新（`inFlight` + `pending` 队列保证不并发踩踏）。

---

## 3. 悬浮迷你胶囊（HUD）状态机与几何规则

### 3.1 视觉与尺寸状态机

[`src/hud/HudCapsule.tsx`](../src/hud/HudCapsule.tsx) 与 [`src-tauri/src/hud.rs`](../src-tauri/src/hud.rs) 协同维护胶囊窗口尺寸，所有模式在 [`src/hud/hud.css`](../src/hud/hud.css) 中保留 `padding: 10px` 透明舞台以完整容纳阴影光晕。

```mermaid
stateDiagram-v2
    [*] --> CompactFree: 启动默认 / 无贴边 (316x74)
    CompactFree --> CompactDocked: 拖拽释放距左/右/上边缘 <= 24px
    CompactDocked --> DockedPeek: 启用 auto_hide_docked 且鼠标离开 > 550ms
    DockedPeek --> CompactDocked: 鼠标移入 Peek 感应条
    CompactDocked --> ExpandedDrawer: 悬停 / 点击展开迷你抽屉 (348x276)
    CompactFree --> ExpandedDrawer: 悬停 / 点击展开迷你抽屉 (348x276)
    ExpandedDrawer --> CompactFree: 收起且 dock_edge == none
    ExpandedDrawer --> CompactDocked: 收起且 dock_edge != none
    CompactDocked --> CompactFree: 点击「解除贴边」或关闭 auto_dock
```

| 模式 | 逻辑尺寸（含 10px 阴影留白） | 触发条件 |
| :--- | :--- | :--- |
| **Compact** | `316 × 74` | 未折叠（默认态或贴边悬停唤醒后） |
| **Expanded** | `348 × 276` | 展开迷你抽屉，展示额度条、活跃工具排行与快捷操作 |
| **Side Peek** | `28 × 88` | `dock_edge` 为 `left` 或 `right`，开启自动半隐且空闲 |
| **Top Peek** | `112 × 28` | `dock_edge` 为 `top`，开启自动半隐且空闲 |

### 3.2 多屏 HiDPI 与贴边锚定算法（[`src-tauri/src/placement.rs`](../src-tauri/src/placement.rs)）

所有尺寸切换均基于物理像素 `WorkArea`（支持副屏负坐标如 `x = -2560` 及 `1.25x / 1.5x / 2.0x` HiDPI 缩放）：

- **`detect_dock_edge`**：计算胶囊到当前显示器 `work_area` 左、右、上三边的距离，最小距离 `<= 24.0 * scale` 时吸附至对应边缘；底部不贴边以避开 Windows 任务栏 / macOS Dock。
- **`resize_for_dock`**：当在 Compact / Peek / Expanded 间切换宽高时：
  - 左贴边锁定左边缘 `work.x`；右贴边锁定右边缘 `work.x + work.width - new_w`；自由或顶部状态若原本更靠右侧，则向右对齐扩展，防止展开面板溢出屏幕右侧；
  - 若向下扩展会超出 `work.y + work.height`，则向上回缩锚定底边，最后统一 `clamp_position`。

---

## 4. 常驻 Python Daemon JSON-RPC 协议

[`src-tauri/src/daemon.rs`](../src-tauri/src/daemon.rs) 维护单个懒加载长驻子进程（`python -u collector/daemon.py`），通过互斥锁保护 `stdin`/`stdout` 行协议。

### 请求格式（每行一个 JSON 对象）

- **执行采集**：
  ```json
  {"id": 1, "op": "run", "args": ["--json", "--local-only"], "env": {"SUB2API_API_KEY": "..."}}
  ```
- **存活与预热探针**：`{"id": 2, "op": "ping"}` → 返回 `{"id": 2, "ok": true, "pid": 12345, "warm": true, "error": null}`
- **热重载采集脚本**：`{"id": 3, "op": "reload"}`
- **优雅退出**：`{"id": 0, "op": "shutdown"}`

### 响应格式

```json
{
  "id": 1,
  "ok": true,
  "exit_code": 0,
  "stdout": "{...}",
  "stderr": "",
  "error": null,
  "elapsed_ms": 62.4,
  "pid": 12345
}
```

### 容错与降级策略
1. `_run_call()` 临时接管 `sys.argv`、`sys.stdout`、`sys.stderr` 及按次注入/恢复的 `os.environ`，不会污染常驻进程与协议管道。
2. 若单次 `send_rpc` 读取失败（如子进程意外崩溃关闭管道），`daemon::run()` 自动 `kill + wait` 清理旧进程并重试启动一次（`restarts += 1`）。
3. 若 `collector/daemon.py` 不存在，自动回退至 `run_cold()`（直接拉起 `usage.30s.py`，超时 180s）。

---

## 5. 双平台构建与 CI/CD 流水线

[`.github/workflows/release.yml`](../.github/workflows/release.yml) 定义了 4 个阶段：

1. **`test` 矩阵（`windows-latest`, `macos-latest`）**：
   - Python：`python -m unittest tests.test_daemon -v`
   - 前端：`pnpm build`（含 `tsc` + `scripts/check-i18n.mjs` + `vite build`）与 `pnpm test`
   - Rust：`cargo test --locked --lib`（覆盖 `daemon.rs`、`placement.rs`、`snapshot.rs`、`store.rs`）
2. **`build-windows`**：下载官方 Python 3.12.10 embeddable (`amd64`) 到 `src-tauri/python/`，安装 `zstandard` 与 `cryptography==50.0.1` 并修改 `._pth` 启用 `site-packages`（通过嵌入 Python 自检 `sqlite3` / `zstandard` / `cryptography`），使用 [`src-tauri/tauri.windows-bundle.conf.json`](../src-tauri/tauri.windows-bundle.conf.json) 将 `python/` 一并打入资源目录；当配置了 `TAURI_SIGNING_PRIVATE_KEY` Secret 时叠加 [`src-tauri/tauri.updater.conf.json`](../src-tauri/tauri.updater.conf.json) 生成 `.exe.sig`。
3. **`build-macos` 矩阵**：分别为 `aarch64-apple-darwin`（`arm64`）与 `x86_64-apple-darwin` 构建 `.dmg`；存在签名密钥时同时生成并重命名 `TokPulse_<arch>.app.tar.gz` 与 `.sig` 避免跨架构覆盖。
4. **`release`**：仅在推送 `refs/tags/v*` 时汇总产物，执行 [`scripts/generate-latest-json.py`](../scripts/generate-latest-json.py) 生成 Tauri v2 `latest.json` 并通过 `softprops/action-gh-release@v2` 发布 GitHub Release。
