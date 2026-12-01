<h1 align="center">TokPulse 脉刻</h1>

<p align="center">
  <strong>Cross-Platform Floating HUD &amp; Telemetry Dashboard for AI Coding Agents</strong><br>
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

## Why TokPulse?

Menu-bar-only monitors easily get clipped, hidden, or pushed behind the notch when your macOS top bar is packed with apps. **TokPulse (脉刻)** solves this by reimagining [**Tokei** (`cclank/tokei`)](https://github.com/cclank/tokei) on top of a unified **Tauri 2 (Rust + React 19 + TypeScript)** desktop architecture for both **macOS** and **Windows**:

- **Never hidden by menu bar overflow**: Your live telemetry lives in an always-on-top **Floating Mini Capsule (HUD)** visible across all macOS Spaces.
- **Faster & lighter refreshes**: A **Rust-managed warm Python JSON-RPC daemon + native filesystem watcher (`notify`)** replaces repeated cold-start Python invocations.
- **Refined desktop UX**: Obsidian dark glassmorphism by default (with adaptive light & system themes), customizable global hotkeys, and zero remote telemetry.

---

## Key Features

### 1. Floating Edge-Docking Capsule (HUD)
- **Independent Desktop Overlay**: Transparent, frameless frosted-glass capsule (`hud` window) with zero outer drop shadow and a 1px border — always visible across all macOS Spaces & fullscreen apps (`NSPanel` NonactivatingPanel) and Windows virtual desktops (`WS_EX_TOOLWINDOW`).
- **Free Placement, Desktop Pin & Edge Snapping**: Place freely anywhere on your desktop with persistent coordinates, click the Pin toggle to lock it in place without edge-docking, or release within 14 logical pixels of the left, right, or top work-area edge to dock cleanly.
- **Auto-Peek When Idle**: Docked capsules shrink into a slim edge tab (`28×52` / `28×88` side, `112×28` top) 550 ms after the pointer leaves, then expand smoothly on hover.
- **Dual-Mode + Native Context Menu**:
  - Defaults to the **Minimal Single-Row Pill** (`380×52`) showing health dot, active quota window, remaining %, reset countdown, and today's tokens/cost (live-synced with your HUD compact metric setting), swapping cleanly to action icons on hover;
  - Switchable to the **Detailed Gauge** (`408×88`) with `tok/s`, calibrated tick bar, sparkline, and `‹ idx/total ›` pager via right-click native context menu or Settings, plus an expandable detail drawer (`408×304`).

### 2. Global Shortcuts, Status Bar Popover & Proactive Alerts
- **Customizable Global Hotkeys** (editable in Settings with instant re-registration):
  - `CommandOrControl+P`: Toggle **Status Bar / Tray Popover**
  - `CommandOrControl+Shift+H`: Toggle floating HUD capsule
- **macOS Menu Bar Readout & Antigravity Quotas**: Runs as a pure menu bar app (`LSUIElement`, no Dock icon); display Claude, Codex, Antigravity (`5h`, `Week`, `3P 5h`, `3P Week`), Kimi, or Grok quota % or token usage right beside the template icon. On Windows, hover the tray icon for full breakdown.
- **468×680 Progressive-Disclosure Popover**: Left-click the tray/menu-bar icon or press `CommandOrControl+P` to open a single-column frosted popover anchored near the tray icon (`Esc` to hide, `R` to refresh). **Starred tools jump to the top and open directly in full detail.**
- **Proactive Desktop Notifications (macOS & Windows)**: Native OS alerts trigger once per reset window when remaining quota drops below threshold or resets back to full (`>=95%`).

### 3. Warm Persistent Collector Engine
- **Resident JSON-RPC Worker** ([`collector/daemon.py`](collector/daemon.py)): Preloads [`collector/usage.30s.py`](collector/usage.30s.py) once in memory, eliminating repeated cold-start latency, with automatic crash recovery and cold fallback.
- **Native FS Watcher**: Rust `notify` recursively watches AI tool session/log directories with 1.8 s debounced refresh triggers (`tokpulse://fs-activity`).
- **Single-Source Snapshot Sharing**: The main `panel` collects once and publishes snapshots through Rust `SnapshotStore` (`tokpulse://usage-state`), so the HUD stays lightweight without duplicate parsing.

### 4. Precision Telemetry Studio Interface
- **Left Navigation Rail + Live Pulse Oscilloscope Stage**: Matte anodized charcoal-slate dark mode (and crisp ceramic light mode) featuring a recessed real-time `tok/s` oscilloscope waveform, 6 time ranges, headline KPIs, capsule toggle, 2×2 labeled quick actions (Privacy / Keep Awake / Share / Refresh), and instant portal tooltips.
- **Cards / Signal Table Dual View + Built-in Guide**: Rebuilt tool faceplates with 3px color signal strips and calibrated tick bars; switch instantly between **Cards** and a high-density **Signals** table (expandable inline), plus a built-in bilingual **Guide** tab.
- **Deep Views**: Model & provider breakdown, project usage, annual activity heatmap, 7-day quota history curves, project trail explorer, and one-click PNG share cards.
- **Bilingual & Dual-Theme**: Built-in Simplified Chinese & English (`zh` / `en`), Dark / Light / System themes, and `tabular-nums` numeric alignment.

### 5. Dual-Track In-App Auto-Updater
- **Signed In-App Updates**: Integrates `tauri-plugin-updater` + `tauri-plugin-process` with Ed25519 signature verification (`latest.json`) for one-click download and relaunch.
- **GitHub Releases Fallback**: Automatically falls back to querying the GitHub Releases API for platform-matching installers when signed updater artifacts are unavailable.

### 6. Privacy First · Zero Telemetry
- All log scanning and cost estimation happen strictly locally; **upstream remote telemetry reporting has been completely removed**.
- Provider API keys (Sub2API, z.ai / GLM, MiniMax) are stored exclusively in the OS credential store (Windows Credential Manager / macOS Keychain) and injected into collector env only when non-local quota queries are enabled.

---

## Supported 33 AI Coding Tools & Providers

| Category | Supported Tools / Providers |
| :--- | :--- |
| **Coding Agents & CLIs** | Claude · Codex · Gemini / Antigravity · GitHub Copilot · OpenCode · Qwen Code · Devin · Hermes · Pi Coding Agent · Prime Agent |
| **AI IDEs & Desktop Harnesses** | Cursor · Zed · Qoder Desktop · QoderWork · Qoder CLI · Qoder CN · WorkBuddy · WorkBuddy Intl. · CodeBuddy · Doubao Work · QwenWork |
| **Model & Ecosystem Tools** | DeepSeek Harness · Kimi Code · MiniMax Code · MiMoCode · Muse Code · Command Code · ZCode · OpenClaw |
| **Quota Aggregators & APIs** | Sub2API · z.ai / GLM · Grok · Grok Bot |

---

## Download & Installation

### macOS (Recommended: One-Line Terminal Install, macOS 13.0+, Apple Silicon `arm64` / Intel `x86_64`)

```bash
curl -fsSL https://raw.githubusercontent.com/LovelyYuumi/tokpulse/main/scripts/install-macos.sh | bash
```

Automatically detects Apple Silicon / Intel, downloads the latest Release, verifies `codesign` integrity, clears quarantine attributes, installs to `/Applications/TokPulse.app`, and launches directly with **zero Gatekeeper prompt** (no "Apple cannot verify..." warning triggered by browser-downloaded DMGs).

<details>
<summary>Prefer manual DMG installation?</summary>

1. Download the `.dmg` matching your Mac architecture from [GitHub Releases](https://github.com/LovelyYuumi/tokpulse/releases), open it, and drag `TokPulse.app` into `Applications` (each DMG also includes `安装说明.txt`).
2. **First-launch note for unnotarized browser downloads**: If macOS Gatekeeper warns that Apple cannot verify the app, clear quarantine once or allow it in Privacy & Security:
   ```bash
   xattr -dr com.apple.quarantine /Applications/TokPulse.app
   ```
   Or open **System Settings → Privacy & Security → Open Anyway** (future in-app updates bypass Gatekeeper automatically).

</details>

### Windows (Windows 10 / 11 x64)

1. Download `TokPulse_*_x64-setup.exe` from [GitHub Releases](https://github.com/LovelyYuumi/tokpulse/releases) (NSIS installer with Simplified Chinese & English setup wizard, per-user install by default).
2. Release builds bundle an embedded Python 3.12 runtime (`zstandard` + `cryptography`), so no system Python installation is required.

> Looking for older versions or preview CI builds? Visit [GitHub Releases](https://github.com/LovelyYuumi/tokpulse/releases) or [Actions Workflow Runs](https://github.com/LovelyYuumi/tokpulse/actions/workflows/release.yml).

---

## Quick Usage Reference

| Action | Behavior |
| :--- | :--- |
| Drag non-button area of HUD | Move freely; release within 36px of Left / Right / Top screen edge to snap |
| Hover docked slim peek tab | Smoothly expands back to compact pill or hover drawer |
| Mouse wheel / arrows on HUD | Cycle across active AI tools |
| Hover HUD → click Undock | Detach capsule back to free-floating mode |
| `CommandOrControl+P` | Toggle status bar / tray popover globally |
| `CommandOrControl+Shift+H` | Toggle floating HUD capsule globally |

### Local Data Directories

- `~/.tokei/`: Shared collector state directory (`config.json`, `quota_history.json`, `quota_detail.json`, `windows-usage-preview.json`, scan caches).
- `~/.tokpulse/`: TokPulse-owned UI & HUD window state (`hud.json` for position, dock edge, auto-peek, and global shortcuts).

---

## Development & Building

### Prerequisites
- **Node.js 22+** & **pnpm**
- **Python 3.9+** (Windows installer bundles Python 3.12 embeddable + `zstandard` + `cryptography`)
- **Rust stable** toolchain
  - Windows: Visual Studio C++ Build Tools (MSVC + Windows SDK) + WebView2 Runtime
  - macOS: Xcode Command Line Tools (`xcode-select --install`)

```bash
pnpm install              # Install frontend dependencies
pnpm dev                  # Vite web preview with local collector dev middleware
pnpm tauri dev            # Full native app (panel + floating HUD + tray + warm daemon)

pnpm build                # TypeScript check + i18n guard + Vite bundle
pnpm check:i18n           # Check for unwrapped CJK strings and en.lproj parity
pnpm test                 # Frontend unit tests (tests/*.test.mjs)
python -m unittest tests.test_daemon tests.test_updater_manifest -v  # Python daemon & manifest tests
cargo test --manifest-path src-tauri/Cargo.toml --lib   # Rust unit tests
```

### Packaging & Releases
- **Windows (`.exe` NSIS)**: Stage Python 3.12 embeddable + `zstandard` + `cryptography` under `src-tauri/python/` and run `pnpm tauri build --bundles nsis --config src-tauri/tauri.windows-bundle.conf.json`.
- **macOS (`.dmg`)**: Run `pnpm tauri build --bundles dmg` (defaults to full bundle `ad-hoc` signing; set `APPLE_SIGNING_IDENTITY` and App Store Connect credentials to enable Developer ID signing & notarization). If Gatekeeper flags a browser-downloaded ad-hoc build on first launch, run once:
  ```bash
  xattr -dr com.apple.quarantine /Applications/TokPulse.app
  ```
- **CI Releases**: Pushing a `v*` tag triggers [`.github/workflows/release.yml`](.github/workflows/release.yml) to build installers and draft/publish a GitHub Release.

---

## Developer & Memory Docs

- [AGENTS.md](AGENTS.md): Persistent context for AI coding agents & contributors (invariants, full 45-command / 10-event Tauri IPC map, guardrails, verification checklist).
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): System architecture diagrams, HUD state machine, Python daemon JSON-RPC spec, and three-window lifecycle.
- [docs/DECISIONS.md](docs/DECISIONS.md): Architecture Decision Records (ADR-001 through ADR-012).

---

## Roadmap

- **v0.1.0 (Released)**: Cross-platform Tauri 2 desktop app, edge-docking auto-peek HUD capsule, warm persistent collector + native FS watcher, 33 tool cards, Precision Telemetry Studio UI, dual-track signed auto-updater, zero telemetry & OS keyring integration.
- **v0.2.0 (Released)**: Three-window architecture (`468×680` single-column progressive-disclosure popover via tray click or `Cmd/Ctrl+P`), true cross-desktop & fullscreen HUD/popover (`NSPanel` on macOS, `WS_EX_TOOLWINDOW` on Windows), dual-mode Minimal/Detailed HUD + native right-click menu, starred tools auto-expanding in popover, Antigravity menu bar quota switches, proactive OS notifications, 4-tab Settings, Rust CORS-free updater fallback, and visual icon-driven Guide.
- **v0.2.1 (Released)**: macOS ad-hoc bundle signing & CI `codesign --verify` gate, native PNG share-image clipboard fix, customizable menu bar/tray icons (6 styles / 6 colors / 3 macOS densities), macOS Dock-aware HUD edge docking & native cursor-bounds auto-peek watchdog, flicker-free opaque popover surface, inline `⌘P`/`Ctrl+P` popover shortcut hint, and macOS Python TLS CA auto-bootstrap fixing pricing table verification.
- **v0.2.2 (Released)**: Prevent Python `__pycache__` writes inside signed `.app` bundles (`-B` + `PYTHONDONTWRITEBYTECODE=1`), add a zero-Gatekeeper macOS one-line installer (`scripts/install-macos.sh`), and ship custom macOS DMGs containing `安装说明.txt`.
- **v0.2.3 (Released)**: Always-visible TPS pill in minimal HUD mode (preserved on hover and docked auto-peek at unified 408px width) and cyan-teal (`#2DD4BF → #38BDF8`) default tray/menu-bar icon including zero-flash startup icon.
- **v0.2.4 (Released)**: Remove the noisy "No local data found" tool list from both the Popover and Main Panel; enable Antigravity weekly quota by default with lowest-remaining-first ordering in the menu bar and tooltip, and unify percentage clamping/rounding and expired-window staleness checks across all surfaces.
- **v0.2.5 (Current)**: Decouple cold-start update checks from the 4-hour periodic cooldown so launching the app always performs one silent check after 3s while keeping the 4-hour background interval.
- **Planned (v0.3+)**:
  - macOS Developer ID code signing & notarization;
  - Incremental Rust migration for high-frequency log parsers (Claude / Codex / Gemini);
  - Multi-device sync, Wrapped yearly recap, and optional posture/break reminders.

---

## Acknowledgements & License

TokPulse is built on top of the open-source collector scripts, pricing catalog, and provider integrations from [**Tokei (`cclank/tokei`)**](https://github.com/cclank/tokei) under the **MIT License**. See [LICENSE](LICENSE) for full license text.
