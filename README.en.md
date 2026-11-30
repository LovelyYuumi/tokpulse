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
- **Independent Desktop Overlay**: Transparent, frameless, always-on-top capsule (`hud` window) that stays visible across all macOS Spaces (`LSUIElement` + `set_visible_on_all_workspaces`). No outer drop shadow — just a 1px border — with adjustable opacity in Settings.
- **Free Placement, Desktop Pin & Edge Snapping**: Place freely anywhere on your desktop with persistent coordinates, click the Pin toggle to lock it in place without edge-docking, or release within 14 logical pixels of the left, right, or top work-area edge to dock cleanly.
- **Auto-Peek When Idle**: Docked capsules automatically shrink into a slim edge tab (`28×88` side / `112×28` top) 550 ms after the pointer leaves, then smoothly expand on hover.
- **Live Pulse & Quick Controls**:
  - Dual-row precision instrument layout (`408×88`): top row displays health LED, tool + quota window label, remaining %, and reset countdown; bottom row pairs live `tok/s` pill, calibrated tick bar, today's tokens & cost, mini sparkline, and `‹ idx/total ›` window pager;
  - Scroll wheel or click `‹ / ›` to cycle across **every active quota window** (e.g. `Codex 5h/week`, `Gemini week/5h`, `Claude/GPT week/5h`), with optional "Skip 100% full windows" toggle and 5s–30s auto-cycling;
  - Red pulsing alert indicator when remaining quota drops below threshold (default 20%, configurable 5%–45%);
  - Expand drawer (`408×304`) for instant per-window breakdown, top active tools, and one-click access to the full dashboard.

### 2. Global Shortcuts, Menu Bar & System Tray
- **Customizable Global Hotkeys** (editable in Settings with instant re-registration):
  - `CommandOrControl+P`: Toggle main dashboard window
  - `CommandOrControl+Shift+H`: Toggle floating HUD capsule
- **macOS Menu Bar Readout**: TokPulse runs as a pure menu bar app (no Dock icon, no window on launch); the menu bar icon shows remaining quota percentages or token usage right next to it (switchable in Settings), with click-to-open dashboard.
- **System Tray / Menu-bar Popover**: Left-click drops a borderless dashboard panel just below the menu bar (dismisses on outside click, Tokei-style); right-click menu provides Open Panel, Toggle HUD, Refresh Now, Settings, Launch at Login, and Quit. On Windows, hover the tray icon for full details (the system tray has no persistent text area).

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

Installers are built via GitHub Actions (or locally from source):

- Check [GitHub Releases](https://github.com/LovelyYuumi/tokpulse/releases) or [Actions Workflow Runs](https://github.com/LovelyYuumi/tokpulse/actions/workflows/release.yml) for installer artifacts.

### Windows (Windows 10 / 11 x64)
1. Download `TokPulse_*_x64-setup.exe` (NSIS installer with Simplified Chinese & English setup wizard, per-user install by default).
2. Release builds bundle an embedded Python 3.12 runtime (`zstandard` + `cryptography`), so no system Python installation is required.

### macOS (macOS 13.0+, Apple Silicon `arm64` / Intel `x86_64`)
1. Download the `.dmg` matching your Mac architecture and drag `TokPulse.app` into `/Applications`.
2. **First-launch note for unsigned/unnotarized builds**: If macOS Gatekeeper warns that the app cannot be verified, clear the quarantine attribute or allow it in Privacy & Security:
   ```bash
   xattr -dr com.apple.quarantine /Applications/TokPulse.app
   ```
   Or go to **System Settings → Privacy & Security → Open Anyway**.

---

## Quick Usage Reference

| Action | Behavior |
| :--- | :--- |
| Drag non-button area of HUD | Move freely; release within 24px of Left / Right / Top screen edge to snap |
| Hover docked slim peek tab | Smoothly expands back to compact pill or hover drawer |
| Mouse wheel / arrows on HUD | Cycle across active AI tools |
| Hover HUD → click Undock | Detach capsule back to free-floating mode |
| `CommandOrControl+P` | Toggle main dashboard panel globally |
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
pnpm test                 # Frontend HUD metrics unit tests (tests/hud-metrics.test.mjs)
python -m unittest tests.test_daemon -v        # Python warm daemon JSON-RPC tests
cargo test --manifest-path src-tauri/Cargo.toml --lib   # Rust unit tests
```

### Packaging & Releases
- **Windows (`.exe` NSIS)**: Stage Python 3.12 embeddable + `zstandard` + `cryptography` under `src-tauri/python/` and run `pnpm tauri build --bundles nsis --config src-tauri/tauri.windows-bundle.conf.json`.
- **macOS (`.dmg`)**: Run `pnpm tauri build --bundles dmg` (uses system `python3` or bundled `src-tauri/python/`).
- **CI Releases**: Pushing a `v*` tag triggers [`.github/workflows/release.yml`](.github/workflows/release.yml) to build installers and draft/publish a GitHub Release.

---

## Developer & Memory Docs

- [AGENTS.md](AGENTS.md): Persistent context for AI coding agents & contributors (invariants, full 32-command / 7-event Tauri IPC map, guardrails, verification checklist).
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): System architecture diagrams, HUD state machine, Python daemon JSON-RPC spec, and dual-window lifecycle.
- [docs/DECISIONS.md](docs/DECISIONS.md): Architecture Decision Records (ADR-001 through ADR-007).

---

## Roadmap

- **v0.1.0 (Delivered)**: Cross-platform Tauri 2 dual-window desktop app, edge-docking auto-peek HUD capsule, warm persistent collector + native FS watcher, 33 tool cards, Precision Telemetry Studio UI (left rail, oscilloscope stage, Cards/Signals dual view, privacy mask), dual-track signed auto-updater, zero telemetry & OS keyring integration.
- **Planned (v0.2+)**:
  - macOS Developer ID code signing & notarization;
  - Incremental Rust migration for high-frequency log parsers (Claude / Codex / Gemini);
  - Multi-device sync, Wrapped yearly recap, and optional posture/break reminders.

---

## Acknowledgements & License

TokPulse is built on top of the open-source collector scripts, pricing catalog, and provider integrations from [**Tokei (`cclank/tokei`)**](https://github.com/cclank/tokei) under the **MIT License**. See [LICENSE](LICENSE) for full license text.
