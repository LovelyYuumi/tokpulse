<h1 align="center">TokPulse 脉刻</h1>

<p align="center">
  <strong>Quota, token and cost tracking for AI coding tools</strong><br>
  <sub>macOS &amp; Windows · Edge-Docking Mini Capsule · Warm Persistent Collector · Zero Telemetry</sub>
</p>

<p align="center">
  <a href="README.md">简体中文</a> ·
  <a href="README.en.md"><strong>English</strong></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Platform-macOS%2013%2B%20%7C%20Windows%2010%2F11-0f172a?style=flat-square" alt="Platform" />
  <img src="https://img.shields.io/badge/Stack-Tauri%202%20%C2%B7%20React%2019%20%C2%B7%20Rust%20%C2%B7%20Python-0284c7?style=flat-square" alt="Stack" />
  <a href="https://github.com/LovelyYuumi/tokpulse/actions/workflows/release.yml"><img src="https://img.shields.io/github/actions/workflow/status/LovelyYuumi/tokpulse/release.yml?style=flat-square&label=CI" alt="CI Status" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-10b981?style=flat-square" alt="License: MIT" /></a>
</p>

---

[One-line macOS install](#one-line-macos-install) · [One-line Windows install](#one-line-windows-install) · [Download the latest release](https://github.com/LovelyYuumi/tokpulse/releases/latest) · [v0.4.2 release notes](releases/v0.4.2.md)

TokPulse shows remaining quotas, reset times and token usage for your AI coding tools. Press `⌘P` on macOS or `Ctrl+P` on Windows for a quick check. Keep the floating capsule on your desktop for ongoing monitoring, or open the main window to review usage and costs.

<p align="center">
  <img src="assets/readme/popover-en.png" width="700" alt="Obsidian Prism popover with Codex and Gemini weekly quotas above today's usage and top contributors" /><br>
  <sub>Obsidian Prism · Sample data</sub>
</p>

## Download & Installation

### One-line macOS install

For Apple silicon and Intel Macs running macOS 13 or later. The collector needs Python 3 on your Mac. Run `python3 --version` in Terminal to check that it's available.

Review the [installer script](scripts/install-macos.sh) before running this command in Terminal.

> The script quits and replaces any existing installation. It tries to remove the app's quarantine attribute and may ask for an administrator password to write to Applications.

```bash
curl -fsSL https://raw.githubusercontent.com/LovelyYuumi/tokpulse/main/scripts/install-macos.sh | bash
```

The script downloads the latest DMG for your architecture, checks the app signature, installs TokPulse at `/Applications/TokPulse.app` and launches it. Press `⌘P` to open the menu bar popover.

**Manual installation**  Download the `.dmg` from the [latest release](https://github.com/LovelyYuumi/tokpulse/releases/latest). Choose `aarch64` for Apple silicon or `x64` for Intel. Open the disk image, drag `TokPulse.app` to Applications and launch it. Updater signatures are separate from Apple notarization. If macOS warns that it can't verify the app, check the download source and keep system protections enabled.

### One-line Windows install

For Windows 10 or 11 (x64). Review the [installer script](scripts/install-windows.ps1) and quit TokPulse from the tray if it's running. Open **Windows PowerShell 5.1 or PowerShell 7** as a regular user and run this command.

```powershell
& ([scriptblock]::Create((Invoke-RestMethod -UseBasicParsing https://raw.githubusercontent.com/LovelyYuumi/tokpulse/main/scripts/install-windows.ps1)))
```

The script downloads the latest installer, checks its SHA-256 hash, then installs TokPulse for the current user and launches it. Press `Ctrl+P` to open the tray popover. The installer includes Python 3.12, `zstandard` and `cryptography`.

**Manual installation**  Download and run `TokPulse_*_x64-setup.exe` from the [latest release](https://github.com/LovelyYuumi/tokpulse/releases/latest). The setup wizard supports English and Simplified Chinese.

[Older releases](https://github.com/LovelyYuumi/tokpulse/releases) · [CI builds](https://github.com/LovelyYuumi/tokpulse/actions/workflows/release.yml)

## Get started

1. **Find TokPulse.** Open it from the menu bar or system tray. The main window starts hidden. If you see no readings, enable your tools in Settings → Tools & Quotas and use them to generate activity.
2. **Watch Codex and Antigravity’s Gemini models together.** In At a glance, select the quota name, check both weekly windows and click outside the menu. Pinned Antigravity windows can stay visible while readings are unavailable. Select a reading to inspect its trend, then go back to your pinned selection.
3. **Understand a metric.** Hover over a question mark or focus it with `Tab`. Press `Esc` to dismiss the hint. Select Today’s analysis to explore usage in the main window.

### Why can daily usage and remaining quota add up to less or more than 100%?

Remaining quota applies to the current cycle. Daily usage adds up observed drops within each cycle on the local calendar day. A drop from 80% to 75% counts as five percentage points. If the quota resets and falls from 100% to 97%, the daily total is eight points. Cross-cycle jumps and changes that cannot be assigned to one day are excluded. Gaps in readings can lead to underestimates.

---

## Key Features

### 1. Floating Edge-Docking Capsule (HUD)
- **Independent Desktop Overlay**: Transparent, frameless frosted-glass capsule (`hud` window) with zero outer drop shadow and a 1px border — always visible across all macOS Spaces & fullscreen apps (`NSPanel` NonactivatingPanel) and Windows virtual desktops (`WS_EX_TOOLWINDOW`).
- **Free Placement, Desktop Pin & Edge Snapping**: Place freely anywhere on your desktop with persistent coordinates, click the Pin toggle to lock it in place without edge-docking, or release within 36 logical pixels of the left, right, or top work-area edge to dock cleanly.
- **Auto-Peek When Idle**: Docked capsules shrink into a slim edge tab (`24×52` / `24×88` side, `112×28` top) 550 ms after the pointer leaves, then expand smoothly on hover.
- **Dual-Mode + Native Context Menu**:
  - **Minimal Pill** (default, `408×52`)  Hover to pause cycling and keep the readings visible. Select `…` for controls and press `Esc` to dismiss them.
  - **Detailed Gauge** (`408×88`)  Right-click to change modes or expand the drawer (`408×304`). The green `tok/s` number shows today’s average for the selected tool or model pool. Hover over the adjacent chart to see recent minimum, average and maximum speeds.
  - **When does the chart appear?** Each point uses newly recorded output tokens divided by their generation time. Idle refreshes add no points. The chart retains up to 16 intervals from the last 15 minutes and appears after at least three valid intervals with a noticeable change in speed. Sampling starts over at midnight or when the app restarts.

### 2. Global Shortcuts, Status Bar Popover & Proactive Alerts
- **Customizable Global Hotkeys** (editable in Settings with instant re-registration):
  - `CommandOrControl+P`: Toggle **Status Bar / Tray Popover**
  - `CommandOrControl+Shift+H`: Toggle floating HUD capsule
- **macOS Menu Bar Readout & Antigravity Quotas**: Runs as a pure menu bar app (`LSUIElement`, no Dock icon); display Claude, Codex, Antigravity (`5h`, `Week`, `3P 5h`, `3P Week`), Kimi, or Grok quota % or token usage right beside the template icon. On Windows, hover the tray icon for full breakdown.
- **Menu bar and tray popover**  Click the tray icon or press `CommandOrControl+P`. Press `R` to refresh or `Esc` to close. Pin your preferred opening page. Quick Actions and the theme settings both offer Popover Lite mode. Select Enable effects in the footer to restore animations when using an animated theme. Hiding the popover stops its effects. Sakura and Aurora animate layers over static artwork. Other animated headers pause canvas rendering after six idle seconds and resume on click or key press.
  - `1` **At a glance**  Check the limit most likely to run out first, recent readings and reset time. Select the quota name to choose Smart focus, Recently used or multiple pinned limits. Select a limit again to unpin it. Click a reading to preview its trend. Recently used follows token increases and quota drops within the same cycle observed today in this app session. Until then, it uses Smart focus. Previewing another alert keeps your pinned choice. The usage change compares compatible readings from the same day and app session. Without quota readings, compare today so far with yesterday’s total.
  - `2` **Tools**  Compare six date ranges and expand individual tools for model, speed, cache and quota details. Starring a tool in the main window also moves it up here. Pin quotas separately in At a glance.
  - `3` **Quota trends**  Review live limits and seven days of usage. Select a limit to see its recent trend or open the main panel for full charts.
  - Tools and Quota trends adjust the popover height to fit the content and available screen space. Scroll to see any remaining rows.
- **How fresh are quotas?**  While your computer is awake and TokPulse is running, a background check runs every minute. Opening the popover or waking your computer can trigger an earlier refresh. Press `R` to refresh manually.
- **What does the asterisk mean?**  A menu bar value such as `90%*` marks a previous reading. Hover to see the collection time. If a Codex or Antigravity reading is at least two minutes old or a full refresh fails, the menu bar and At a glance can retain the previous reading for up to an hour within the same cycle. Live readings come first and only live values drive the ring. Readings that have reset, are invalid or cannot be tied to the current cycle are omitted or shown as `—`.
- **When Antigravity readings are unavailable**  Make sure Antigravity is running and signed in, then press `R` in the popover. TokPulse keeps your pins and retries on the next scan when the local service registers again. At a glance can show a previous reading with its age only if the account matches, the window has not reset and the reading is at most an hour old. Previous readings do not affect depletion forecasts.
- **Proactive Desktop Notifications (macOS & Windows)**: Native OS alerts trigger once per reset window when remaining quota drops below threshold or resets back to full (`>=95%`).
- **Missing Codex quota?**  Check the pinned Codex card in At a glance. After a network timeout, wait 15 seconds and press `R` to retry. Repeated failures increase the delay. If sign-in fails, check your ChatGPT session in Codex. API keys used by other tools such as Pi do not affect this quota. If you use a custom Codex directory, make sure TokPulse receives an absolute `CODEX_HOME` path at startup.

### Gemini App on macOS

At a glance and Tools list chats, sent messages and replies in Gemini’s local cache. Counts may include synced messages and decrease when the cache is cleared. Message counts and encrypted byte sizes never contribute to token totals, speed or cost. Antigravity and Gemini CLI still use local logs.

Tools can show Gemini’s saved model and automatic selection setting without Accessibility permission. Verified choices include Hydrogen, Neon and Carbon. TokPulse hides the saved choice when multiple user caches exist, the model is unknown or the two selectors disagree. If window reading is enabled, the visible model picker takes precedence. Individual replies may use a different model, so TokPulse never attributes past messages to the current selection.

To read official limits, enable window reading in Tools → Gemini App. This optional feature is off by default and requires macOS Privacy & Security → Accessibility permission for TokPulse. Leave Gemini Settings → Usage limits open and refresh TokPulse. Common English and Chinese layouts are supported. After a successful reading, pin a window in At a glance. Once the page closes, the next refresh removes live limits and keeps a dated reference on the card for up to 15 minutes. History includes only observed readings. The number of modes at their limit in the app log cannot establish a remaining percentage.

### 3. Warm Persistent Collector Engine
- **Resident JSON-RPC Worker** ([`collector/daemon.py`](collector/daemon.py)): Preloads [`collector/usage.30s.py`](collector/usage.30s.py) once in memory, eliminating repeated cold-start latency, with automatic crash recovery and cold fallback.
- **Native FS Watcher**: Rust `notify` recursively watches AI tool session/log directories with 1.8 s debounced refresh triggers (`tokpulse://fs-activity`).
- **Single-Source Snapshot Sharing**: The main `panel` collects once and publishes snapshots through Rust `SnapshotStore` (`tokpulse://usage-state`), so the HUD and popover can reuse the same readings.

### 4. Main window, analysis and themes
- **Themes**  Open Settings → Themes or Quick Actions to browse 12 looks. Hover to preview scenes. Set the color scheme and motion separately. System Reduce Motion keeps scenes still.
- **Overview**  Pick a date range to view tokens and estimated costs. Quotas always show current readings. Select a tool for model, cache and speed details or use Cards for side-by-side comparisons. Press `/` to search and `Esc` to clear.
- **Quota forecast** Open Quota to check each window. Estimates use up to three hours of continuous readings, with at least 15 minutes, two drops and a decrease of at least 0.5 percentage points. A refill, new reset cycle or gap over 15 minutes restarts sampling. Usage changes affect the estimate.
- **Cost insights** Review daily costs and model and project rankings separately in USD and CNY. Orange bars mark days at or above twice the median of up to seven earlier days with costs in the selected period. At least three earlier priced days are required. Select a bar to see the tools behind that day. Public price estimates may differ from actual bills.
- **Year in review** Choose a calendar year with recorded usage to see monthly totals, active days, longest streak and peak day. Copy a 1080 × 1350 PNG that includes only dates and usage statistics. The app does not upload the image.
- **Quick Actions and Help**  Toggle the desktop capsule, hide accounts and email addresses, keep the computer awake or copy a usage image. Help links to relevant settings and reports and explains each metric.
- **Analysis**  Switch between Usage, Cost trends and the annual report. Usage and costs share a time range. Open Projects from the main navigation for directories and recent activity.
- **Bilingual & Dual-Theme**: Built-in Simplified Chinese & English (`zh` / `en`), Dark / Light / System themes, and `tabular-nums` numeric alignment.

### 5. Automatic checks and manual installation

Use **Settings → Updates & Diagnostics → Automatically check for updates**. Your preference carries over when you upgrade. You can always select **Check for Updates** even if automatic checks are off.

| Trigger | Behavior |
| --- | --- |
| App launch | Check once after about 3 seconds |
| While running | Check one hour after the last successful check |
| Wake from sleep | Run one overdue check, even after several missed hours |
| Failed check | Retry after 15 minutes, then resume hourly checks on success |
| Manual check | Check immediately unless a check is already running |

Available updates appear in the main window and the menu bar or tray popover. A failed check leaves a known update visible. Select the update button to download, verify the signature, install and restart. When only a standalone installer is available, the button opens a manual download.

### 6. Privacy First · Zero Telemetry
- All log scanning and cost estimation happen strictly locally; **upstream remote telemetry reporting has been completely removed**.
- Provider API keys (Sub2API, z.ai / GLM, MiniMax) are stored exclusively in the OS credential store (Windows Credential Manager / macOS Keychain) and injected into collector env only when non-local quota queries are enabled.

---

## Supported tools and providers

| Category | Supported Tools / Providers |
| :--- | :--- |
| **Coding Agents & CLIs** | Claude · Codex · Gemini CLI / Antigravity · Gemini App (macOS) · GitHub Copilot · OpenCode · Qwen Code · Devin · Hermes · Pi Coding Agent · Prime Agent |
| **AI IDEs & Desktop Harnesses** | Cursor · Zed · Qoder Desktop · QoderWork · Qoder CLI · Qoder CN · WorkBuddy · WorkBuddy Intl. · CodeBuddy · Doubao Work · QwenWork |
| **Model & Ecosystem Tools** | DeepSeek Harness · Kimi Code · MiniMax Code · MiMoCode · Muse Code · Command Code · ZCode · OpenClaw |
| **Quota Aggregators & APIs** | Sub2API · z.ai / GLM · Grok · Grok Bot |

---

## Quick Usage Reference

| Action | Behavior |
| :--- | :--- |
| Drag non-button area of HUD | Move freely; release within 36px of Left / Right / Top screen edge to snap |
| Hover docked slim peek tab | Restore the capsule and select Expand to see details |
| Mouse wheel / arrows on HUD | Cycle across active AI tools |
| Expand the HUD → select Undock | Detach capsule back to free-floating mode |
| `CommandOrControl+P` | Toggle status bar / tray popover globally |
| `CommandOrControl+Shift+H` | Toggle floating HUD capsule globally |
| Quick Actions → Copy usage image | Copy a PNG for the selected period to the clipboard |

### Local Data Directories

- `~/.tokei/`: Shared collector state directory (`config.json`, `quota_history.json`, `quota_detail.json`, `windows-usage-preview.json`, scan caches).
- `~/.tokpulse/`: TokPulse-owned UI & HUD window state (`hud.json` for position, dock edge, auto-peek, and global shortcuts).

---

## Development & Building

### Prerequisites
- **Node.js 22.18+** & **pnpm 12**
- **Python 3.12** (matches CI, Windows installer bundles Python 3.12 embeddable + `zstandard` + `cryptography`)
- **Rust stable** toolchain
  - Windows: Visual Studio C++ Build Tools (MSVC + Windows SDK) + WebView2 Runtime
  - macOS: Xcode Command Line Tools (`xcode-select --install`)

```bash
pnpm install --frozen-lockfile  # Install frontend dependencies
pnpm dev                  # Vite web preview with local collector dev middleware
pnpm tauri dev            # Full native app (panel + floating HUD + tray + warm daemon)

pnpm build                # TypeScript check + i18n guard + Vite bundle
pnpm check:i18n           # Check for unwrapped CJK strings and en.lproj parity
pnpm test                 # Frontend unit tests (tests/*.test.mjs)
python3 -m unittest discover -s tests -p 'test_*.py' -v  # Collector, daemon, and release tests
cargo test --manifest-path src-tauri/Cargo.toml --locked --lib  # Rust unit tests
```

### Packaging & Releases
- **Windows (`.exe` NSIS)**: Stage Python 3.12 embeddable + `zstandard` + `cryptography` under `src-tauri/python/` and run `pnpm tauri build --bundles nsis --config src-tauri/tauri.windows-bundle.conf.json`.
- **macOS (`.dmg`)**: Run `pnpm tauri build --bundles dmg`. Builds are ad-hoc signed by default; configure Apple Developer ID and notarization credentials for a notarized build.
- **CI releases**: Once all four version entries match and `main` is green, tag that commit with `vMAJOR.MINOR.PATCH` and push the tag. The [release workflow](.github/workflows/release.yml) checks all three installers, updater signatures, and draft assets before publishing. Manual runs build without publishing.

---

## Roadmap

- **v0.1.0 (Released)**: Cross-platform Tauri 2 desktop app, edge-docking auto-peek HUD capsule, warm persistent collector + native FS watcher, 33 tool cards, Precision Telemetry Studio UI, dual-track signed auto-updater, zero telemetry & OS keyring integration.
- **v0.2.0 (Released)**: Three-window architecture (`468×680` single-column progressive-disclosure popover via tray click or `Cmd/Ctrl+P`), true cross-desktop & fullscreen HUD/popover (`NSPanel` on macOS, `WS_EX_TOOLWINDOW` on Windows), dual-mode Minimal/Detailed HUD + native right-click menu, starred tools auto-expanding in popover, Antigravity menu bar quota switches, proactive OS notifications, 4-tab Settings, Rust CORS-free updater fallback, and visual icon-driven Guide.
- **v0.2.1 (Released)**: macOS ad-hoc bundle signing & CI `codesign --verify` gate, native PNG share-image clipboard fix, customizable menu bar/tray icons (6 styles / 6 colors / 3 macOS densities), macOS Dock-aware HUD edge docking & native cursor-bounds auto-peek watchdog, flicker-free opaque popover surface, inline `⌘P`/`Ctrl+P` popover shortcut hint, and macOS Python TLS CA auto-bootstrap fixing pricing table verification.
- **v0.2.2 (Released)**: Prevent Python `__pycache__` writes inside signed `.app` bundles (`-B` + `PYTHONDONTWRITEBYTECODE=1`), add a one-line macOS installer (`scripts/install-macos.sh`), and ship custom macOS DMGs containing `安装说明.txt`.
- **v0.2.3 (Released)**: Always-visible TPS pill in minimal HUD mode (preserved on hover and docked auto-peek at unified 408px width) and cyan-teal (`#2DD4BF → #38BDF8`) default tray/menu-bar icon including zero-flash startup icon.
- **v0.2.4 (Released)**: Remove the noisy "No local data found" tool list from both the Popover and Main Panel; enable Antigravity weekly quota by default with lowest-remaining-first ordering in the menu bar and tooltip, and unify percentage clamping/rounding and expired-window staleness checks across all surfaces.
- **v0.2.5 (Released)**: Decouple cold-start update checks from the 4-hour periodic cooldown so launching the app always performs one silent check after 3s while keeping the 4-hour background interval.
- **v0.2.6 (Released)**: Rebuild the tray popover as a 760×840 two-column mini dashboard (every tool card open by default with aligned tops, star/per-card copy removed) plus a persistent daily quota-burn section (today's percentage, 7-day mini bars, expandable remaining trend); the quota curve page now respects the Tools & Quota toggles and remembers the selected tool.
- **v0.2.7**: A Prism tray popover with height-aware columns, visible model speed and cache readings, and highlights only when readings change. Lite mode keeps all data available without animations. Also reduces redundant collection and improves Codex history retention, timeout recovery, and release signature checks.
- **[v0.3.0](releases/v0.3.0.md)**  Pin multiple quotas, get corrected Codex estimates across resets, explore cost trends and yearly reports, choose from 12 themes, read inline hints and update from the popover.
- **[v0.3.1](releases/v0.3.1.md)**  Hourly checks, catch-up on wake, 15-minute retries and persistent update notices across both windows.
- **[v0.3.2](releases/v0.3.2.md)**  The pulse logo in the main window and popover follows the theme and color scheme. The system tray icon keeps its separate color setting.
- **[v0.3.3](releases/v0.3.3.md)**  The HUD tracks recent speed per tool and model pool. Antigravity recovery, popover layout and Codex refresh performance have improved.
- **[v0.3.4](releases/v0.3.4.md)**  View Gemini App message counts and optional quota readings on macOS. Antigravity recovery and source labels are more reliable.
- **[v0.3.5](releases/v0.3.5.md)**  Background quota checks continue with the panel hidden. The tray drops expired percentages, and the popover labels previous readings and shows precise reset times.
- **[v0.3.6](releases/v0.3.6.md)**  The menu bar and At a glance now agree on previous quota readings. Hover for collection times. Windows also gains a one-line installer.
- **[v0.3.7](releases/v0.3.7.md)**  Codex quota checks continue if a session cache fails. At a glance explains missing readings and allows faster retries after a network timeout.
- **[v0.3.8](releases/v0.3.8.md)**  Restores quota readings on affected Antigravity 2.42.0 installations. TokPulse can reconnect on the next scan after detecting a local service restart.
- **[v0.4.0](releases/v0.4.0.md)**  Syncs upstream Tokei v1.0.64 collector and pricing engine, and adds a 4-step first-launch onboarding wizard, Codex Service Tier rate cards and monthly quotas, Antigravity multi-account offline snapshots, OpenCode Go / DevEco Code cards, and Annual Report rankings with PNG export.
- **[v0.4.2](releases/v0.4.2.md)**  Fixes inflated daily quota consumption, duplicate drop events, broken depletion forecasts, and false "Recent" spotlight hijacks caused by oscillating Antigravity quota readings.
- **[v0.4.1](releases/v0.4.1.md)**  Fixes leaked SQLite handles on Windows, prevents double-counted Antigravity ledger totals during pricing-version migration, and restores accurate `antigravity` origin labels for UUID sessions.
- **Future directions**
  - macOS Developer ID code signing & notarization;
  - Incremental Rust migration for high-frequency log parsers (Claude / Codex / Gemini);
  - Multi-device sync and optional break reminders.

---

## Acknowledgements & License

TokPulse is built on top of the open-source collector scripts, pricing catalog, and provider integrations from [**Tokei (`cclank/tokei`)**](https://github.com/cclank/tokei) under the **MIT License**. See [LICENSE](LICENSE) for full license text.
