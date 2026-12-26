<h1 align="center">TokPulse 脉刻</h1>

<p align="center">
  <strong>AI 编程工具的用量、额度与成本监控</strong><br>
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

[macOS 一行安装](#macos-一行安装) · [Windows 一行安装](#windows-一行安装) · [下载最新版](https://github.com/LovelyYuumi/tokpulse/releases/latest) · [v0.4.2 更新说明](releases/v0.4.2.md)

TokPulse（脉刻）让你在编程时随时查看 AI 工具的剩余额度、重置时间和 Token 用量。按 `⌘P`（Windows 上按 `Ctrl+P`）打开弹窗，想持续关注就把小胶囊留在桌面，复盘时再打开主面板。

<p align="center">
  <img src="assets/readme/popover-zh.png" width="700" alt="黑曜棱镜主题的速览，Codex 和 Gemini 两项周额度并排显示，下方是今日用量与来源" /><br>
  <sub>黑曜棱镜主题 · 示例数据</sub>
</p>

## 下载与安装

### macOS 一行安装

适用于 macOS 13 及以上的 Apple 芯片和 Intel Mac。采集器需要本机的 Python 3，先在终端运行 `python3 --version` 确认可用。

请先查看[安装脚本](scripts/install-macos.sh)，确认信任后在终端执行下面的命令。

> 脚本会关闭正在运行的 TokPulse，替换已有版本，并尝试移除该应用的下载隔离标记。写入「应用程序」文件夹时可能需要管理员密码。

```bash
curl -fsSL https://raw.githubusercontent.com/LovelyYuumi/tokpulse/main/scripts/install-macos.sh | bash
```

脚本会自动选择对应架构的最新版 DMG，检查应用签名，安装到 `/Applications/TokPulse.app` 并启动。按 `⌘P` 打开菜单栏弹窗。

**手动安装**　从[最新发布页](https://github.com/LovelyYuumi/tokpulse/releases/latest)下载 `.dmg`，Apple 芯片选 `aarch64`，Intel 选 `x64`。打开镜像，将 `TokPulse.app` 拖入「应用程序」后启动。应用内更新签名与 Apple 公证相互独立。若 macOS 提示无法验证应用，请先确认下载来源，保留系统安全检查。

### Windows 一行安装

适用于 Windows 10 / 11（x64）。请先查看[安装脚本](scripts/install-windows.ps1)，确认信任后，在普通用户的 **Windows PowerShell 5.1 或 PowerShell 7** 中运行。若 TokPulse 正在运行，请先从托盘退出。

```powershell
& ([scriptblock]::Create((Invoke-RestMethod -UseBasicParsing https://raw.githubusercontent.com/LovelyYuumi/tokpulse/main/scripts/install-windows.ps1)))
```

脚本会下载最新版安装包，核对 SHA-256，通过后自动为当前用户安装并启动 TokPulse。按 `Ctrl+P` 打开托盘弹窗。安装包已内置 Python 3.12、`zstandard` 和 `cryptography`，无需另装 Python。

**手动安装**　从[最新发布页](https://github.com/LovelyYuumi/tokpulse/releases/latest)下载并运行 `TokPulse_*_x64-setup.exe`，按中文或英文向导完成安装。

[历史版本](https://github.com/LovelyYuumi/tokpulse/releases) · [测试构建](https://github.com/LovelyYuumi/tokpulse/actions/workflows/release.yml)

## 第一次使用

1. **找到 TokPulse**　从菜单栏或系统托盘打开弹窗。启动后没有主窗口是正常的。如果尚无数据，在「设置 → 工具与额度」确认工具已启用，并先在对应工具里产生用量。
2. **同时关注 Codex 和 Antigravity 的 Gemini 模型**　在「速览」点额度名称，依次勾选两个周额度，再点空白处收起菜单。暂时无法读取的 Antigravity 周期也可保留在速览中。点击任意读数可临时展开走势，返回后保留组合。
3. **看懂读数**　把鼠标移到问号上，或按 `Tab` 聚焦问号。按 `Esc` 先收起说明。点击「今日分析」可以在主面板继续查看用量。

### 为什么今日消耗和当前剩余加起来不一定是 100%？

「剩余」针对当前额度周期，「每日额度消耗」按本地日期汇总同一周期内观测到的下降。例如，周额度在今天从 80% 降到 75%，今天观测到的消耗是 5 个百分点。重置后若从 100% 又降到 97%，今日合计是 8 个百分点。跨周期的差值和无法归属的跨日变化不计入，缺少读数时可能低估实际用量。

---

## 核心特性

### 1. 悬浮贴边迷你胶囊（Floating Mini Capsule HUD）
- **永不被菜单栏遮挡**：独立于系统顶栏之外的透明置顶浮窗，macOS（`NSPanel`）与 Windows（`WS_EX_TOOLWINDOW`）均支持**跨所有桌面空间与全屏应用常驻显示**；胶囊无外阴影、克制磨砂玻璃 + 1px 描边，透明度可在设置中调节。
- **自由拖放、桌面固定与边缘磁吸**：默认可自由放置在桌面任意位置并记住坐标；点击胶囊图钉或设置开关即可锁定在当前桌面位置（防误触且不触发贴边）；拖动到屏幕左、右、上边缘（36px 逻辑阈值内）则自动吸附对齐。
- **空闲自动半隐（Auto-Peek）**：贴边状态下鼠标离开 550ms 后自动收缩为细窄感应条（侧边 `24×52`/`24×88`，顶部 `112×28`），悬停即平滑展开。
- **双形态 + 原生右键菜单**：
  - **极简单行**（默认，`408×52`）　鼠标移入时暂停轮播并保留读数。点右侧「…」打开操作按钮，按 `Esc` 收起。
  - **双行仪表**（`408×88`）　右键胶囊可切换模式或展开详情（`408×304`）。绿色 `tok/s` 数字是当前工具或模型池的今日平均输出速度，旁边的小图显示近期变化。悬停可查看最低、平均和最高速度。
  - **曲线何时出现？** 每次刷新按新增输出 Token 数和对应的生成耗时计算区间均速，空闲刷新不计入。最近 15 分钟内最多保留 16 个区间，至少 3 个有效区间且速度有明显变化时才显示。应用重启或跨天后重新积累。
  - 鼠标滚轮或点击 `‹ / ›` 逐个遍历活跃额度窗口（如 `Codex 5h/周`、`Antigravity Gemini 周/5h`、`Claude/GPT 周/5h`），剩余额度低于阈值时呈现红色脉动告警。

### 2. 全局快捷键、状态栏弹层与系统通知
- **全局快捷键**（可在设置页自定义，即时生效）：
  - `Ctrl/Cmd + P`：呼出 / 收起 **状态栏 / 托盘紧凑弹层**
  - `Ctrl/Cmd + Shift + H`：显示 / 隐藏悬浮胶囊
- **macOS 菜单栏常驻读数 & Antigravity 支持**：应用以纯菜单栏形态运行（无 Dock 图标、启动不弹窗），菜单栏白色模板图标右侧可直接显示 Claude、Codex、Antigravity（Gemini 5h/周 & 3P 5h/周）、Kimi、Grok 的额度百分比或 Token 用量；Windows 上悬停托盘图标查看完整明细。
- **菜单栏与托盘弹窗**　点击托盘图标或按 `Cmd/Ctrl + P` 打开，按 `R` 刷新，按 `Esc` 收起。图钉可以设置每次打开的页面。底栏「快捷操作」或「设置 → 特效主题」中的「弹窗轻量模式」可单独暂停弹窗动效。使用动态主题时，点弹窗左下角「开启动效」即可恢复。
  - `1` **速览**　首先提示用尽或预计最早耗尽的额度，显示剩余走势和重置时间。点击额度名称选择智能关注、最近使用或同时固定多个工具及周期。再点一次取消固定，点击读数临时展开走势。最近使用依赖本次运行中今日的 Token 增长或同周期余量下降，尚未观测到变化时按智能规则显示。点告急提醒可以临时查看其他额度，固定偏好会保留。下方显示今日用量、估算成本和主要来源，点工具名就在弹窗内看详情。「上次查看后」仅比较本次运行中同一天、统计范围一致的有效快照。没有可用额度读数时改为对比今日至今与昨日全天的用量。
  - `2` **工具明细**　切换六档用量范围，展开查看模型、输出速度、缓存命中率与各周期额度。在主窗口用星标置顶工具可同步调整这里的顺序。速览中固定的额度单独设置。
  - `3` **额度趋势**　查看各工具当前额度和七天消耗记录。点一行回到对应窗口的速览，需要更长时间的分析时点击「查看完整曲线」。
  - 工具明细和额度趋势会按内容与屏幕可用高度调整弹窗大小，空间不足时可滚动查看。
- **额度多久更新一次？**　电脑清醒且 TokPulse 运行时，后台每分钟检查是否需要刷新。打开弹窗或唤醒电脑时也会按需补查。按 `R` 可手动刷新。
- **菜单栏的星号是什么意思？**　例如 `90%*` 表示上次读到的剩余额度，悬停可查看采集时间。Codex 或 Antigravity 的读数满两分钟，或整次刷新失败时，菜单栏和速览可保留同一周期内最多一小时的上次读数。实时额度优先显示，旧读数不影响环形图标。已重置、来源失效或无法确认旧读数所在周期时，显示 `—` 或隐藏该项。
- **Antigravity 暂时读不到额度时**　确认 Antigravity 已启动并登录，然后在弹窗中按 `R`。TokPulse 会保留已固定的周期，检测到本机服务重新注册后会在下一轮采集时重试。只有确认账号一致、周期未重置且读数在一小时内，速览才会显示带时间的上次余量。旧读数不参与耗尽预测。
- **主动桌面系统通知（macOS & Windows）**：在工具额度跨过低额阈值或重置恢复满额（`>=95%`）时发送原生系统通知提醒。
- **Codex 额度暂时读不到怎么办？**　查看速览中固定的 Codex 卡片。网络超时后，首次可在 15 秒后按 `R` 重试。连续失败会逐步延长等待时间。若提示登录失效，请在 Codex 中确认 ChatGPT 登录。Pi 等其他工具使用的 API Key 不影响 Codex 订阅额度。若使用自定义目录，请确保 TokPulse 启动时也能读取绝对路径环境变量 `CODEX_HOME`。

### Gemini App（macOS）

「速览」和「工具明细」会单独列出 Gemini App 本机缓存的会话、发送和回复数。缓存可能包含其他设备同步的消息，也可能因清理而减少。消息条数和加密字节数不计入 Token、速度或费用。Antigravity 与 Gemini CLI 继续按本地日志统计。

「工具明细」可直接读取 Gemini 的本机模型偏好和自动选模状态，无需辅助功能权限。目前已核对 Hydrogen、Neon 和 Carbon。检测到多个用户缓存、模型编号未知或两处偏好尚未同步时，会隐藏本机偏好。启用窗口读取后，优先显示窗口中选中的模型。选中的模型可能与实际回复模型不同，TokPulse 不会据此给历史消息分配模型。

如需读取官方额度，在「工具明细 → Gemini App」启用窗口读取。此功能默认关闭，需要在 macOS「隐私与安全性 → 辅助功能」中授权 TokPulse。打开 Gemini 的「设置 → 用量限额」，保持页面打开并刷新 TokPulse。支持简体中文、繁体中文和英文的常见布局。成功读取后可在速览固定周期。关掉页面后，下一次刷新会移除实时读数，工具卡片最多保留 15 分钟的上次读数。额度历史仅包含成功读取的快照。客户端日志中的达限模式数无法换算成剩余额度。

### 3. 常驻热采集引擎（Warm Collector + FS Watcher）
- **常驻 JSON-RPC Worker**（[`collector/daemon.py`](collector/daemon.py)）：启动后在内存中预加载 [`collector/usage.30s.py`](collector/usage.30s.py)，避免每次刷新重复冷启动 Python 解释器；异常退出时自动重启恢复，并支持冷启动降级兜底。
- **原生文件监听**：Rust `notify` 递归监听常见 AI 工具本地日志/会话目录，变更后 1.8 秒防抖触发面板无感增量刷新。
- **单源快照共享**：主窗口（`panel`）作为唯一采集源，通过 Rust 内存快照（`SnapshotStore`）向悬浮胶囊和菜单栏弹窗推送 `tokpulse://usage-state` 事件，零重复计算。

### 4. 主面板、分析与特效主题
- **特效主题**　在「设置 → 特效主题」或「快捷操作」中选择 12 套外观。悬停预览黑曜棱镜、霓虹夜航、深海水母等场景。深浅配色和动效强度可以分别调整。系统开启减少动态效果时保留静态画面。弹窗隐藏后暂停主题动画。樱吹雪和极光雪境在静态头图上叠加动态花瓣或光幕，其他动态头图在停止操作约 6 秒后暂停重绘，点击或按键可唤醒。
- **概览**　选择日期范围，查看 Token 用量和估算成本。额度一直显示当前读数。点工具行查看模型、缓存和速度，或切换到「卡片」并排查看。按 `/` 搜索，按 `Esc` 清空搜索。
- **额度预测**　在「额度」查看各窗口的消耗速度和预计耗尽时间。估算使用最近 3 小时内的连续读数，至少观察 15 分钟、发生两次下降且累计下降不低于 0.5 个百分点。重置、回升或采样中断超过 15 分钟后重新积累样本。用量变化会影响结果。
- **成本洞察**　按美元、人民币分别展示每日估算成本与模型、项目排行。橙色标记达到此前最多 7 个有费用记录日中位数两倍的日期，同一时段至少需要 3 个历史计费日。点击柱形查看工具来源。费用按公开价格估算，可能与实际订阅账单不同。
- **年度报告**　选择有记录的自然年，查看每月用量、活跃天数、最长连续天数及峰值日。点击「复制年报图片」生成 1080×1350 PNG，图片只包含日期与用量统计，不会自动上传。
- **快捷操作与帮助**　显示桌面胶囊、隐藏账号和邮箱、保持电脑唤醒或复制用量图。帮助页可以按问题跳转到相应设置和报表，也能查阅指标说明。
- **分析**　在用量分析、成本趋势和年度报告之间切换，用量与成本共用时间范围。项目目录和活动记录在主导航的「项目」中。
- **双语 & 双主题**：简体中文 / English 实时切换，深色 / 浅色 / 跟随系统，等宽数字 `tabular-nums` 对齐。

### 5. 自动检查与手动安装

在「设置 → 更新与诊断」打开或关闭「自动检查更新」。升级会保留之前的选择。关闭自动检查后，仍可随时点「检查更新」。

| 何时 | TokPulse 的行为 |
| --- | --- |
| 启动应用 | 约 3 秒后检查一次 |
| 持续运行 | 从上次成功检查算起，1 小时后再检查 |
| 从休眠中唤醒 | 已到检查时间就补查一次，错过多个小时也不会连续请求 |
| 检查失败 | 15 分钟后重试，成功后恢复每小时一次 |
| 手动检查 | 无需等待自动检查时间，已有检查进行时不重复发起 |

发现新版后，主窗口和菜单栏或托盘弹窗会显示提示。点击更新按钮才会下载、验签、安装并重启。已知的新版提示在检查失败时仍会保留。只有普通安装包时，按钮会引导你手动下载。

### 6. 隐私优先 · 零遥测
- 所有日志解析均在本地完成，**已彻底移除上游的远程遥测上报**。
- Sub2API、z.ai / GLM、MiniMax 的 API Key 仅存储在操作系统原生凭据库（Windows 凭据管理器 / macOS 钥匙串），仅在非 `--local-only` 采集时通过进程环境变量按需注入，不以明文写入普通配置文件。

---

## 支持的 AI 编程工具与平台

| 分类 | 支持工具 / 平台 |
| :--- | :--- |
| **主流编程智能体与 CLI** | Claude · Codex · Gemini CLI / Antigravity · Gemini App (macOS) · GitHub Copilot · OpenCode · Qwen Code · Devin · Hermes · Pi Coding Agent · Prime Agent |
| **AI IDE 与桌面工作台** | Cursor · Zed · Qoder Desktop · QoderWork · Qoder CLI · Qoder CN · WorkBuddy · WorkBuddy Intl. · CodeBuddy · Doubao Work · QwenWork（千问办公） |
| **国产 / 模型与生态工具** | DeepSeek Harness · Kimi Code · MiniMax Code · MiMoCode · Muse Code · Command Code · ZCode · OpenClaw |
| **额度聚合与模型供应商** | Sub2API · z.ai / GLM · Grok · Grok Bot |

---

## 日常使用与交互速查

| 操作 / 入口 | 说明 |
| :--- | :--- |
| 拖动悬浮胶囊非按钮区域 | 自由移动位置；靠近屏幕左/右/上边缘 36px 时自动磁吸贴边 |
| 鼠标移入已半隐的贴边条 | 恢复显示胶囊，点展开按钮查看详情 |
| 胶囊上滚动鼠标滚轮 / 点切换按钮 | 在多个活跃工具间切换查看 |
| 展开胶囊详情 → 点击「取消贴边」 | 让贴边胶囊回到桌面自由悬浮状态 |
| `Ctrl/Cmd + P` | 全局切换状态栏弹层显隐（可在「设置 → 胶囊与托盘」修改） |
| `Ctrl/Cmd + Shift + H` | 全局切换悬浮胶囊显隐（可在「设置 → 胶囊与托盘」修改） |
| 快捷操作 → 复制用量图 | 把当前用量范围的 PNG 图片复制到剪贴板 |

### 本地数据与配置目录

- `~/.tokei/`：与 Python 采集脚本共享的运行目录（包含 `config.json`、`quota_history.json`、`quota_detail.json`、`windows-usage-preview.json` 及扫描缓存）。
- `~/.tokpulse/`：TokPulse 原生窗口与交互配置（如 `hud.json`，记录胶囊位置、贴边方向、自动半隐及全局快捷键）。

---

## 本地开发与打包构建

### 环境依赖
- **Node.js 22.18+** 与 **pnpm 12**
- **Python 3.12**（与 CI 一致，Windows 打包需 Python 3.12 嵌入式运行时 + `zstandard` + `cryptography`）
- **Rust stable** 工具链
  - Windows：Visual Studio C++ Build Tools（MSVC + Windows SDK）与 WebView2 Runtime
  - macOS：Xcode Command Line Tools（`xcode-select --install`）

### 常用命令

```bash
pnpm install --frozen-lockfile  # 安装前端依赖
pnpm dev                  # 仅前端浏览（Vite 开发服务器，连接本地 collector 中间件）
pnpm tauri dev            # 启动完整原生桌面应用（主面板 + 悬浮胶囊 + 托盘 + 常驻守护进程）

pnpm build                # TypeScript 类型检查 + i18n 守卫校验 + Vite 打包
pnpm check:i18n           # 单独检查未包裹的中文字符及 en.lproj key 一致性
pnpm test                 # 前端单测 (tests/*.test.mjs)
python3 -m unittest discover -s tests -p 'test_*.py' -v  # Python 采集、守护进程与发布测试
cargo test --manifest-path src-tauri/Cargo.toml --locked --lib  # Rust 后端单元测试
```

### 构建安装包 & 自动发版
- **Windows NSIS**：将 Python 3.12 embeddable 及 `zstandard`、`cryptography` 放入 `src-tauri/python/`，执行 `pnpm tauri build --bundles nsis --config src-tauri/tauri.windows-bundle.conf.json`。
- **macOS DMG**：执行 `pnpm tauri build --bundles dmg`。默认是 ad-hoc 签名；配置 Apple Developer ID 和公证凭据后可签名并公证。
- **GitHub Actions 自动发版**：四处版本号一致、`main` 测试通过后，向该提交添加并推送 `vMAJOR.MINOR.PATCH` 标签。[发布工作流](.github/workflows/release.yml) 校验三平台安装包、更新签名与草稿资产，再公开 Release。手动触发只构建，不发布。

---

## 演进路线（Roadmap）

- **v0.1.0（已发布）**：跨平台 Tauri 2 双窗口桌面应用、贴边半隐悬浮胶囊、常驻热采集 Daemon + 原生文件监听、33 款工具支持、精密脉动仪界面、双轨应用内签名自动更新、零遥测与系统凭据库集成。
- **v0.2.0（已发布）**：三窗口协同（`468×680` 单列渐进披露状态栏弹层 + `Cmd/Ctrl+P` 唤出）、macOS `NSPanel` / Windows `WS_EX_TOOLWINDOW` 跨桌面全屏常驻、双形态极简/双行 HUD + 原生右键菜单、星标置顶直接展开详情、Antigravity 菜单栏/托盘额度开关、主动低额与满血恢复系统通知、4 分组设置页、Rust 零 CORS 更新兜底与全图标化「使用指南」。
- **v0.2.1（已发布）**：macOS Ad-hoc 完整 Bundle 签名与 CI `codesign --verify` 门禁、分享图原生 PNG 剪贴板写入修复、菜单栏/托盘图标自定义（6 种样式 / 6 种配色 / macOS 三档显示密度）、macOS Dock 避让贴边与原生鼠标坐标自动半隐看门狗、纯不透明无闪烁状态栏弹层、状态栏内嵌 `⌘P`/`Ctrl+P` 快捷提示，以及 macOS Python TLS CA 自动回退修复模型价格表核对。
- **v0.2.2（已发布）**：修复 Python 采集器写入 `__pycache__` 破坏 `.app` 签名完整性问题（全链路 `-B` / `PYTHONDONTWRITEBYTECODE=1`）、新增 macOS 一行终端安装脚本（`scripts/install-macos.sh`），以及定制 DMG 镜像内附 `安装说明.txt`。
- **v0.2.3（已发布）**：悬浮胶囊极简单行模式常驻显示 TPS 速率（悬停与贴边自动半隐不再遮挡，宽度统一为 408px），默认菜单栏/托盘图标配色升级为青碧信号（`#2DD4BF → #38BDF8`，含启动首帧无闪白图标）。
- **v0.2.4（已发布）**：移除弹层与主面板底部的「未检测到本地数据」冗长列表；默认启用 Antigravity 周额度并按剩余百分比升序展示菜单栏读数与提示，全端统一取整钳位与过期窗口判定以消除菜单栏与弹窗百分比偏差。
- **v0.2.5（已发布）**：修复「启动时自动检查更新」被 4 小时后台巡检冷却拦截的问题，每次冷启动延迟 3 秒稳定执行一次静默检查，后台运行仍保持 4 小时周期巡检。
- **v0.2.6（已发布）**：状态栏弹层重构为 760×840 双列迷你仪表盘（全部工具卡片默认同屏直展、顶部严格对齐、移除星标与单卡复制），新增「每日额度消耗」常驻区块（今日消耗百分比 + 7 天迷你柱 + 展开剩余走势）；额度曲线页跟随「工具与额度」开关过滤并记住上次选择的工具。
- **v0.2.7**：棱镜弹层、错落双列卡片、直接显示模型速度和缓存命中、只在实际读数变化时高亮。轻量模式关闭特效不隐藏数据；减少重复采集并修复 Codex 账本保留、超时恢复与发布签名校验。
- **[v0.3.0](releases/v0.3.0.md)**　速览支持多额度固定，修复 Codex 跨周期消耗误算，新增成本趋势、年度报告、12 套主题、问号说明和弹窗一键更新。
- **[v0.3.1](releases/v0.3.1.md)**　自动检查改为每小时一次，支持休眠唤醒补查、失败后 15 分钟重试和双窗口更新提醒。
- **[v0.3.2](releases/v0.3.2.md)**　主窗口和弹窗左上角的脉冲图标随主题与深浅模式变色，系统托盘图标仍可独立配色。
- **[v0.3.3](releases/v0.3.3.md)**　悬浮胶囊按工具和模型池展示近期速度，改善 Antigravity 额度恢复、弹窗布局与 Codex 刷新性能。
- **[v0.3.4](releases/v0.3.4.md)**　在 macOS 单独查看 Gemini App 的消息统计和可选额度读数，改进 Antigravity 的恢复检测和来源标注。
- **[v0.3.5](releases/v0.3.5.md)**　后台按分钟检查额度，改进唤醒和快捷键补刷。菜单栏隐藏失效百分比，速览标明上次读数和具体重置时间。
- **[v0.3.6](releases/v0.3.6.md)**　菜单栏与速览统一上次额度读数的显示规则，悬停查看采集时间。新增 Windows 一行安装。
- **[v0.3.7](releases/v0.3.7.md)**　修复 Codex 会话缓存损坏时用量和额度一起消失的问题。速览会提示额度读取失败的原因，网络超时后可更快重试。
- **[v0.3.8](releases/v0.3.8.md)**　修复 Antigravity 2.42.0 部分环境下无法读取额度的问题。检测到本机服务重启后，下一轮采集即可重新连接。
- **[v0.4.0](releases/v0.4.0.md)**　同步上游 Tokei v1.0.64 采集与定价引擎，新增首次启动 4 步引导教程、Codex 费率档位卡与月额度、Antigravity 多账号离线快照、OpenCode Go / DevEco Code 支持，以及年度报告工具排行与 PNG 导出。
- **[v0.4.2](releases/v0.4.2.md)**　修复 Antigravity 额度读数抖动导致的每日消耗虚高、变动明细重复记账、耗尽预测中断及「最近使用」误切换。
- **[v0.4.1](releases/v0.4.1.md)**　修复 Windows 下 SQLite 异常连接未关闭导致的文件占用、Antigravity 历史账本升级时双倍累计，以及 UUID 会话来源标记。
- **后续方向**
  - macOS Apple 代码签名 / 公证流程；
  - 高频核心解析器（Claude / Codex / Gemini）增量迁移至原生 Rust，进一步压缩延迟与 CPU 占用；
  - 多设备同步与可选的休息提醒。

---

## 致谢与开源协议

- **致谢**：TokPulse 的底层多工具日志解析器、模型定价目录与供应商额度查询逻辑基于开源项目 [**Tokei (`cclank/tokei`)**](https://github.com/cclank/tokei) 构建，在此向原作者及贡献者致以诚挚感谢。
- **开源协议**：本项目基于 **MIT License** 开源，详见 [LICENSE](LICENSE)。
