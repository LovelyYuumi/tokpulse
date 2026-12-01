# AGENTS.md — TokPulse（脉刻）项目记忆与开发规范

本文件为人类开发者与 AI Coding Agent 提供跨会话的完整上下文记忆，避免重复踩坑或破坏既有架构约束。

---

## 1. 项目身份与硬性约束（Invariants）

- **产品名称**：TokPulse（脉刻）
- **应用标识**：`com.tokpulse.app`
- **GitHub 仓库**：`https://github.com/LovelyYuumi/tokpulse`（默认分支 `main`）
- **上游参考项目**：基于开源项目 [`cclank/tokei`](https://github.com/cclank/tokei) 衍生（只读参考，不回写上游目录）。
- **零遥测底线**：已彻底删除上游 `ActivityReporter` / 远程心跳上报逻辑，**禁止**以任何形式重新引入向第三方域名发送使用遥测的代码。
- **MIT 署名保留**：对外发布文件（`LICENSE`、`README.md`、`README.en.md`、设置页关于信息）必须保留对 `cclank/tokei` 的上游版权与致谢声明。
- **个人本机环境备忘**：若维护者本机有自定义工具链目录、本地代理或只读参考路径，统一记录在已加入 `.gitignore` 的 `AGENTS.local.md`（不提交至公开仓库）。

---

## 2. 仓库目录结构与模块职责

```text
tokpulse/
├── collector/
│   ├── daemon.py                 # 常驻 Python JSON-RPC 守护进程（预加载 usage.30s.py）
│   ├── usage.30s.py              # 核心多工具日志扫描、定价与额度计算脚本
│   ├── windows_native.py         # Windows 辅助桥接脚本（已去除遥测）
│   ├── doubaowork-quota.js       # 豆包办公（Doubao Work）桌面额度读取辅助脚本
│   ├── pricing.json              # 模型单价目录
│   └── pricing_overrides.json    # 本地单价覆盖配置
├── src-tauri/
│   ├── tauri.conf.json           # Tauri 2 配置（panel / hud / popover 三窗口、updater 公钥与 endpoint、NSIS/DMG）
│   ├── tauri.windows-bundle.conf.json # Windows 发布包叠加配置（额外打入内嵌 python/ 运行时）
│   ├── Info.plist                # macOS 合并配置：LSUIElement=true（accessory，无 Dock + HUD/Popover 跨 Space）
│   ├── tauri.updater.conf.json   # CI 发布叠加配置（启用 createUpdaterArtifacts 签名产物）
│   ├── Cargo.toml / Cargo.lock   # Rust 依赖与 release profile
│   ├── capabilities/
│   │   ├── default.json          # panel 主窗口权限范围（含 updater/process）
│   │   ├── hud.json              # hud 悬浮窗权限范围
│   │   └── popover.json          # popover 状态栏/托盘弹层权限范围
│   ├── icons/                    # 多分辨率 PNG + tray-template.png + icon.ico + icon.icns
│   └── src/
│       ├── lib.rs                # App 构建入口、40 个 Command 注册、系统托盘（模板图标+菜单栏文字）与全局插件
│       ├── main.rs               # 二进制入口（调用 tokpulse_lib::run）
│       ├── daemon.rs             # 常驻 Python Worker 进程托管、RPC 收发、异常重启与冷启动回退
│       ├── watcher.rs            # notify 递归文件监听（21+ 日志目录，1.8s 防抖发射 tokpulse://fs-activity）
│       ├── hud.rs                # 悬浮胶囊状态管理、跨桌面（NSPanel / WS_EX_TOOLWINDOW）、贴边磁吸与持久化
│       ├── popover.rs            # 状态栏/托盘紧凑弹层生命周期、NSPanel 跨 Space、失焦防抖与多屏定位
│       ├── placement.rs          # 多屏 HiDPI / 负坐标 WorkArea 几何钳位、贴边检测与托盘弹层锚定纯函数
│       ├── panel.rs              # panel 完整主面板窗口显隐控制与全局快捷键注册/热更新
│       ├── snapshot.rs           # Leader/Follower 内存快照共享（SnapshotStore → hud & popover）
│       ├── updater.rs            # Rust reqwest CORS-free 版本检查兜底与跨窗口更新状态同步
│       ├── store.rs              # ~/.tokei 与 ~/.tokpulse 文件原子读写及 OS Keyring 凭据存取
│       ├── power.rs              # Windows/macOS 防休眠（KeepAwake）控制
│       └── grok_auth.rs          # Grok Bot 授权状态探测与触发
├── src/
│   ├── main.tsx                  # React 入口：依据 ?surface=hud/popover 分流渲染 HudCapsule / PopoverApp / 主面板 App
│   ├── App.tsx                   # 精密脉动仪主壳：左导航 Rail（含 2×2 带标签快捷区）、更新横幅、示波主舞台、卡片/信号表双视图
│   ├── popover/
│   │   ├── PopoverApp.tsx        # 状态栏/托盘紧凑弹层（头部操作、6 档范围 Tab、双列卡片网格、底部快捷条）
│   │   └── popover.css           # 紧凑弹层暗/浅双主题样式与跨浏览器滚动条适配
│   ├── hud/
│   │   ├── HudCapsule.tsx        # 悬浮胶囊视图（双行精密仪器 408×88 / 展开抽屉 408×304 / 贴边 Peek + 逐窗口切换 + Sparkline）
│   │   ├── hudMetrics.ts         # 遥测聚合、逐窗口轮播切片、健康状态判定（healthy/warn/critical）、速率采样队列
│   │   └── hud.css               # 透明胶囊样式、10px 透明留白（.hud-stage）、--hud-alpha 透明度（须在 .hud-stage 作用域声明 surface）、无外阴影、浅色适配
│   ├── cards/
│   │   ├── registry.ts           # 全量 33 张 AI 工具卡片注册与默认顺序
│   │   ├── spec.ts / shared.tsx / CycleSpendRow.tsx
│   │   └── *.tsx                 # claude, codex, gemini, grok, doubaowork, hermes, openclaw, providerQuota, qoder, qwenwork, tokenUsage
│   ├── pages/
│   │   ├── Dashboard.tsx         # 数据面板（模型/供应商/项目/热力图）
│   │   ├── Guide.tsx             # 内置双语使用指南与指标口径说明页
│   │   ├── Projects.tsx          # 项目足迹
│   │   ├── QuotaHistory.tsx      # 7 天额度历史曲线
│   │   └── Settings.tsx          # 设置页 + settings/{UpdateSection,HudSettingsSection,MaintenanceSections,PrivacySection,ProviderQuotaSection,...}
│   ├── lib/                      # collector, updater, semver, privacyMask, hudPrefs, i18n, store, prefs, native, surface, themeMode...
│   ├── ui/                       # theme.ts (Theme 色板、T、fill、fs), Icon.tsx, Tooltip.tsx (120ms Portal 悬浮提示), kit.tsx, models.tsx
│   └── styles/global.css         # 精密脉动仪（Precision Telemetry Studio）暗/浅双主题 CSS 变量体系
├── localization/en.lproj/
│   └── Localizable.strings       # 英文翻译词表（中文源码直出，英文按表映射）
├── scripts/
│   ├── check-i18n.mjs            # AST 校验：拦截未包裹 L() 的中文字符与占位符数量不匹配
│   ├── generate-icons.mjs        # 图标资源生成脚本
│   └── generate-latest-json.py   # Tauri v2 updater latest.json 清单生成脚本
├── tests/
│   ├── test_daemon.py            # Python JSON-RPC 守护进程集成测试
│   ├── test_updater_manifest.py  # latest.json 清单生成单元测试
│   ├── hud-metrics.test.mjs      # HUD 聚合与健康分级单元测试
│   └── updater.test.mjs          # 版本比较与 GitHub Release 资源匹配单元测试
├── docs/
│   ├── ARCHITECTURE.md           # 系统架构、协议与状态机深入说明
│   └── DECISIONS.md              # 架构决策记录（ADR-001 ~ ADR-012）
└── .github/workflows/release.yml # GitHub Actions CI（win/mac 测试 + NSIS/DMG 打包与 Release）
```

---

## 3. 三窗口架构与 Tauri IPC 契约

### 3.1 窗口职责划分
- **`panel`（Leader，[src-tauri/tauri.conf.json](src-tauri/tauri.conf.json)）**：
  - `url: "index.html"`，默认 `1040×760`（最小 `460×480`），恢复标准完整窗口装饰（`decorations: true`, `resizable: true`），关闭按钮 `prevent_close()` 后隐藏至托盘；通过托盘菜单“打开主面板”或弹层右上角最大化图标按钮唤出。macOS 使用 `ActivationPolicy::Accessory`+`LSUIElement`（无 Dock 图标），菜单栏使用白色模板图标（`tray-template.png`）+ 右侧紧凑读数（`set_tray_title`）；Windows 托盘不支持常驻文字、仅 tooltip。
  - **唯一权限**：只有 `panel` 可调用 `run_collector`、`run_collector_raw`、`publish_usage_snapshot`、`publish_update_state`、`send_os_notification`。
- **`popover`（Follower，状态栏 / 托盘紧凑弹层）**：
  - `url: "index.html?surface=popover"`，默认 `468×680`（随屏幕 WorkArea 88% 自适应钳位，最小高度 `380`），无边框纯不透明圆角置顶（避免透明 `WKWebView` 下 `backdrop-filter` 触发 `CABackdropLayer` 闪烁；`skipTaskbar: true`, `alwaysOnTop: true`, `shadow: true`）。采用单列摘要优先卡片（`.pop-card`）配合星标直接展开详情、就地展开详情抽屉、范围下划线 Tab 与首启可关闭引导条，支持 `R` 立即刷新与 `Esc` 隐藏，以及全局快捷键 `Cmd/Ctrl+P` 唤出/收起。
  - 点击系统托盘/菜单栏图标左键时触发 `popover::toggle`：依据点击位置 `tray_rect` 与屏幕 WorkArea（macOS 菜单栏下方 / Windows 底部或顶部任务栏上方）智能定位弹出；失焦（`Focused(false)`）自动隐藏（附带 280ms 再次点击托盘防重开去抖）。
  - macOS 转为 `PopoverPanel`（`NonactivatingPanel`, `level=26`, `CanJoinAllSpaces | FullScreenAuxiliary | IgnoresCycle`），在全屏或任意 Space 点击菜单栏均不切桌面；Windows 施加 `WS_EX_TOOLWINDOW` 避免出现在任务栏与 Alt+Tab。
- **`hud`（Follower，桌面悬浮胶囊）**：
  - `url: "index.html?surface=hud"`，初始 `visible: false` 由 `hud::init_window` 在完成原生窗口配置并定位后再显隐；透明无边框始终置顶（`decorations: false`, `transparent: true`, `alwaysOnTop: true`, `skipTaskbar: true`, `shadow: false`, `closable: false`）。
  - macOS 下启用 `macOSPrivateApi: true`（Cargo feature `macos-private-api`）；`src-tauri/Info.plist` 设 `LSUIElement=true`；并通过 `tauri-nspanel` 在隐藏态先转为 `NSPanel`（`HudPanel`），设置 `NSWindowStyleMask::NonactivatingPanel` + `level=25`（`Status`）+ `CanJoinAllSpaces | FullScreenAuxiliary | IgnoresCycle`，之后全程使用 `panel.show()`（`orderFrontRegardless`）/ `panel.hide()`，保证 release 模式下跨所有 Space 与全屏应用常驻可见（tauri#9556）。
  - Windows 下通过 `hud::apply_windows_tool_window` 附加 `WS_EX_TOOLWINDOW` 并移除 `WS_EX_APPWINDOW`，实现跨 Windows 虚拟桌面（`Win+Ctrl+Left/Right`）常驻且不占用 Alt+Tab。
  - 胶囊无外阴影（`--hud-shadow: none`），采用克制磨砂玻璃（`backdrop-filter: blur`）与 1px 描边；`.hud-stage` 的 `10px` 为透明几何留白；支持极简单行（默认 `minimal`）与双行仪表（`detailed`）双形态、悬停显示控制按钮与原生右键菜单（`hud_show_context_menu`）。
  - 5 种精确窗口尺寸（含 `.hud-stage` 的 `10px` 透明留白）：
    - Minimal Pill（默认单行胶囊）：`380×52`
    - Detailed Compact（双行仪表）：`408×88`
    - Expanded（详情抽屉）：`408×304`
    - Side Peek（左/右贴边半隐）：`24×52`（极简）/ `24×88`（双行）
    - Top Peek（顶部贴边半隐）：`112×28`
  - `SNAP_THRESHOLD_LOGICAL = 36.0`，仅检测 `Left` / `Right` / `Top` 三边，不吸底部任务栏/Dock；支持 `locked`（桌面固定模式，不响应拖拽与贴边）与 `WindowEvent::Moved` 释放去抖持久化坐标。

### 3.2 已注册的全部 45 个 Tauri Commands（见 [`src-tauri/src/lib.rs`](src-tauri/src/lib.rs)）

| 分类 | Command 名称 | 说明 |
| :--- | :--- | :--- |
| **采集与诊断** | `run_collector` | 仅 `panel` 可调用；通过 `daemon.rs` 执行采集（注入 Keyring 凭据） |
| | `run_collector_raw` | 仅 `panel` 可调用；冷启动采集返回 stdout/stderr/exit_code/elapsed（8s 超时） |
| | `get_engine_diagnostics` | 返回 `daemon` 统计（warm/pid/calls/last_elapsed_ms/restarts）与 `watcher` 状态 |
| **系统托盘与平台** | `set_tray_tooltip` | 更新托盘悬停摘要文案 |
| | `set_tray_title` | 更新 macOS 菜单栏文字（Windows 上为 no-op） |
| | `set_tray_icon` | 仅 `panel` 可调用；动态切换系统托盘/菜单栏图标样式与配色（含 macOS template 模式） |
| | `set_tray_menu_labels` | 按当前语言动态刷新托盘菜单文本与自启勾选态 |
| | `quit_app` | 停止 `watcher`，优雅关闭 Python `daemon`，退出进程 |
| | `set_keep_awake` / `keep_awake_active` | 设置/查询系统防休眠状态 |
| | `get_platform_info` | 返回 `(os, arch)` 元组供更新器匹配 GitHub Releases 安装包 |
| | `send_os_notification` | 仅 `panel` 可调用；通过 `tauri-plugin-notification` 发送跨平台系统通知 |
| | `copy_png_to_clipboard` | 通过 `tauri-plugin-clipboard-manager` 将分享图 PNG 写入系统剪贴板 |
| **Grok 授权** | `grok_bot_authorization_status` / `authorize_grok_bot` | 检测或发起 Grok Bot 授权流程 |
| **主面板与弹层** | `open_main_window` | 隐藏 `popover` 并显示聚焦 `panel`，校验可选 `range` 后发射 `tokpulse://open-home` |
| | `hide_main_window` | 隐藏 `panel` 到托盘 |
| | `hide_popover` | 隐藏状态栏/托盘 `popover` 弹层 |
| | `open_settings_window` | 隐藏 `popover`，打开 `panel` 并跳转设置页（支持可选 `tab` 分组参数） |
| | `set_global_shortcuts` | 重新注册面板与 HUD 全局快捷键，失败自动回滚并持久化 `hud.json` |
| **悬浮胶囊 HUD** | `hud_get_state` | 读取当前 `HudConfig` |
| | `hud_set_visible` / `hud_toggle` | 设置/翻转胶囊可见性，持久化并广播 `tokpulse://hud-state` |
| | `hud_set_size` | 按 `dock_edge` 锚定缩放窗口宽高并刷新坐标，避免展开溢出屏幕 |
| | `hud_snap_to_edge` / `hud_undock` | 拖拽结束后检测 24px 贴边吸附 / 解除贴边并内缩 28px |
| | `hud_update_prefs` | 更新 `auto_dock`、`auto_hide_docked`、`locked` 并广播 `tokpulse://hud-state` |
| | `hud_show_context_menu` | 弹出原生右击上下文菜单（切换胶囊形态/锁定/展开/打开弹层或主面板/隐藏） |
| | `hud_is_cursor_inside` | 轮询系统鼠标坐标是否在悬浮胶囊外框内，兜底 macOS `NSPanel` 贴边自动半隐 |
| **快照与更新同步** | `get_usage_snapshot` | `hud`/`popover` 启动时拉取最新 `UsageSnapshot`（含递增 `revision`） |
| | `publish_usage_snapshot` | 仅 `panel` 可调用；更新 `SnapshotStore` 并向 `hud` 与 `popover` 推送 `tokpulse://usage-state` |
| | `request_usage_refresh` | 任意窗口向 `panel` 发射 `tokpulse://refresh` |
| | `check_release_fallback` | Rust 侧 `reqwest` 请求 `latest.json` 与 Releases API，绕过 WebView CORS 并尊重系统代理 |
| | `get_update_state` / `publish_update_state` / `request_update_action` | 跨窗口同步更新状态与触发检查/安装动作 |
| **本地文件与密钥** | `read_tokei_file` / `write_tokei_file` | 安全读写 `~/.tokei/<name>`（原子临时文件 rename，禁止路径穿越与隐藏文件） |
| | `read_tokpulse_file` / `write_tokpulse_file` | 安全读写 `~/.tokpulse/<name>` |
| | `read_tokei_config` / `update_tokei_config` | 互斥读取 / 增量 patch `~/.tokei/config.json`（null 键删除） |
| | `has_secret` / `set_secret` / `delete_secret` | OS Keyring 凭据操作（`sub2api` / `zai` / `minimax`） |

### 3.3 Tauri Events 列表
- `tokpulse://usage-state`：`snapshot.rs` → `hud` & `popover`（`UsageSnapshot`）
- `tokpulse://update-state`：`updater.rs` → `popover` & `hud`（`SharedUpdateState`）
- `tokpulse://update-action`：托盘 / `popover` → `panel`（`"check"` / `"install"`）
- `tokpulse://fs-activity`：`watcher.rs` → `panel`（文件变更 1.8s 防抖事件）
- `tokpulse://hud-state`：`hud.rs` / `panel.rs` → 全局广播（`HudConfig`）
- `tokpulse://refresh`：托盘 / `popover` / `request_usage_refresh` → `panel`
- `tokpulse://panel-shown`：`panel.rs` → `panel`（窗口从隐藏唤醒时触发）
- `tokpulse://popover-shown`：`popover.rs` → `popover`（弹层每次展开时触发）
- `tokpulse://open-home`：`panel.rs` → `panel`（附带可选 `RangeKey`）
- `tokpulse://open-settings`：托盘菜单 / `popover` → `panel`

---

## 4. 数据存储与凭据边界

1. **`~/.tokei/`（与采集脚本共享）**：`config.json`、`quota_history.json`、`quota_detail.json`、`windows-usage-preview.json` 及工具扫描缓存。Rust 侧通过 `TOKEI_WINDOWS_STATE_DIR` 传递给 Python。
2. **`~/.tokpulse/`（TokPulse 独占）**：`hud.json`（`visible`、`expanded`、`dock_edge`、`x`、`y`、`auto_hide_docked`、`auto_dock`、`global_shortcut`、`hud_shortcut`）。
3. **测试目录覆盖（Debug Build）**：`TOKPULSE_TEST_STATE_DIR` 与 `TOKEI_TEST_STATE_DIR` 必须为绝对路径。
4. **OS Keyring（`keyring` v3）**：
   - Service 名：`com.tokpulse.app.provider-api-key`
   - 允许的 provider：`("sub2api", "SUB2API_API_KEY")`、`("zai", "Z_AI_API_KEY")`、`("minimax", "TOKEI_MINIMAX_API_KEY")`
   - 当采集参数含 `--local-only` 时，`store::collector_credentials()` 返回空集合，**绝不**注入任何远程 API Key。

---

## 5. 开发规范与避坑清单（Guardrails）

1. **i18n 守卫必过（[`scripts/check-i18n.mjs`](scripts/check-i18n.mjs)）**：
   - `pnpm build` 会强制执行 AST 扫描：任何出现在 `src/**/*.ts*` 中未用 `L("...")` 包裹的中文字面量都会导致构建失败（极少数如语言名本身可用 `// l10n-ignore`）。
   - `L(...)` 第一个参数必须是静态字符串字面量，**禁止模板插值** `L(\`...\${v}\`)`；动态参数必须使用 `%@` 或 `%1$@`，并在 [`localization/en.lproj/Localizable.strings`](localization/en.lproj/Localizable.strings) 中补全对应英文 key，否则 `Missing key in en.lproj` 报错。
2. **双主题颜色规范**：
   - 禁止在组件或卡片中硬编码浅色/深色背景或文字颜色；统一使用 [`src/ui/theme.ts`](src/ui/theme.ts) 的 `T.primary/secondary/tertiary`、`fill(alpha)`、`rgba(Theme.*)` 与 [`src/styles/global.css`](src/styles/global.css) 的 CSS 变量。
   - 悬浮胶囊 `.hud-css` 通过 `:root[data-theme="light"]` 与内联 `--hud-alpha` 协同渲染。注意 CSS 自定义属性在**声明处**解析：`--hud-surface` 必须与内联 `--hud-alpha` 同在 `.hud-stage` 作用域声明，否则透明度滑块无效。改动样式时需同时验证暗色与浅色模式对比度。
3. **Python Daemon `stdin`/`stdout` 严格隔离（[`collector/daemon.py`](collector/daemon.py)）**：
   - `_PROTO_IN` 与 `_PROTO_OUT` 独占 JSON-RPC 通信；每次 `_run_call()` 临时重定向 `sys.stdout`/`sys.stderr` 到内存 `StringIO` 后于 `finally` 还原。禁止直接向原始 stdout 写调试日志，否则 Rust `serde_json::from_str` 会报 `Invalid worker JSON response`。
   - 必须使用 `while True: raw_line = _PROTO_IN.readline(); if not raw_line: break`（Python 某些版本的 `for line in sys.stdin` 会预读缓冲导致管道阻塞）。
   - [`tests/test_daemon.py`](tests/test_daemon.py) 中断言行读取失败时，切勿在成功分支中无条件求值 `proc.stderr.read()`（常驻进程 stderr 未关闭会导致测试永久挂起）。
4. **Windows `vite` / `tauri` 开发期 Python 运行**：
   - Rust `daemon.rs` 依次查找 `TOKPULSE_SCRIPT`/`TOKPULSE_DAEMON_SCRIPT`/`TOKPULSE_PYTHON` → `resource_dir/collector` 与 `resource_dir/python` → `CARGO_MANIFEST_DIR/../collector/` → 系统 `python`/`python3`。
   - Windows 子进程固定传 `CREATE_NO_WINDOW (0x0800_0000)` 防止弹出控制台黑框。
5. **新增 AI 工具卡片标准步骤**：
   1. 在 `collector/usage.30s.py` 实现数据采集与 JSON 输出字段；
   2. 在 [`src/lib/types.ts`](src/lib/types.ts) 补全 TypeScript 类型定义；
   3. 在 [`src/ui/theme.ts`](src/ui/theme.ts) 添加工具专属 `Theme` RGB 色彩；
   4. 在 `src/cards/` 实现卡片组件并在 [`src/cards/registry.ts`](src/cards/registry.ts) 注册；在 [`src/pages/Settings.tsx`](src/pages/Settings.tsx) 检查 `SETTINGS_CARD_ORDER` 与 [`src/pages/settings/collectorConfig.ts`](src/pages/settings/collectorConfig.ts) 映射；
   5. 若工具写入新本地日志目录，将其加入 [`src-tauri/src/watcher.rs`](src-tauri/src/watcher.rs) 的 `candidate_log_dirs()`；
   6. 在 [`localization/en.lproj/Localizable.strings`](localization/en.lproj/Localizable.strings) 补充新增中文文案的英文翻译，运行 `pnpm build && pnpm test`。

---

## 6. 标准验证命令清单

```bash
# 1. Python 常驻守护进程协议与热刷新测试
python -m unittest tests.test_daemon -v

# 2. 前端 TypeScript 检查 + i18n AST 守卫 + Vite 构建 + HUD 单元测试
pnpm build && pnpm test

# 3. Rust 后端单元测试（Windows PowerShell 下若未自动加载 MSVC 环境，需先调 vcvars64.bat）
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

Windows 下若终端未自动加载 MSVC 链接器环境，可先在 `"x64 Native Tools Command Prompt for VS 2022"`（或先调用 `vcvars64.bat`）后再运行上述 `cargo test` 命令。

---

## 7. 已知状态与待办事项（截至当前提交）

1. **CI 构建修复状态**：
   - Run `46158008981` 中 `Test (windows-latest)` 与 `Test (macos-latest)` 均已通过，而三个安装包 Job 因 `tauri v2.13.0` 与 `@tauri-apps/api v2.12.5` 版本不一致失败。
   - 已对齐 `package.json` 中的 `@tauri-apps/api` 与 `@tauri-apps/cli` 到 `^2.13.0`（同步更新 `pnpm-lock.yaml`），并将 [`.github/workflows/release.yml`](.github/workflows/release.yml) 的 `pnpm` 版本对齐到 `12`。
   - 已新增 [`src-tauri/tauri.windows-bundle.conf.json`](src-tauri/tauri.windows-bundle.conf.json) 叠加配置，在 Windows NSIS 打包时将嵌入式 Python 运行时（`src-tauri/python/`）打包至应用资源目录（与 `daemon.rs` 的 `resources.join("python").join("python.exe")` 对齐），同时不影响本地无 `python/` 目录时的 `pnpm tauri dev`。
2. **v1.1+ 规划延后项**（未纳入 v0.1.0）：
   - 多设备 Git Sync 跨机数据合并
   - Wrapped 年度 / 阶段总结视图
   - 久坐 / 休息提醒功能
   - 核心高频日志扫描器（Claude / Codex / Gemini）增量迁移至原生 Rust
