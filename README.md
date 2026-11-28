<h1 align="center">TokPulse 脉刻</h1>

<p align="center">
  <strong>Cross-Platform Floating HUD &amp; Telemetry Dashboard for AI Coding Agents</strong><br>
  <sub>macOS &amp; Windows · Always-on Edge-Docking Capsule · Warm Persistent Collector · Zero Telemetry</sub>
</p>

---

## Why TokPulse?

Menu-bar-only monitors easily get hidden or pushed out when your macOS top bar is crowded. **TokPulse (脉刻)** solves this with a sleek, unified **Tauri 2 (Rust + React + TypeScript)** desktop app for both **macOS** and **Windows**:

- **Floating Edge-Docking Capsule (HUD)**: Lives cleanly on your desktop (across all macOS Spaces) — never hidden by crowded menu bar icons. Supports free drag-and-drop, automatic snapping to left/right/top screen edges, auto-peek half-hide when idle, scroll-wheel tool switching, live `tok/s` waveform sparkline, and low-quota pulse alerts.
- **Global Shortcuts**: Toggle the full dashboard (`CommandOrControl+Shift+T`) or the floating capsule (`CommandOrControl+Shift+H`) from anywhere, customizable in Settings.
- **Warm Persistent Collector Engine**: Keeps the Python collector preloaded in a resident JSON-RPC worker (`collector/daemon.py`) paired with native filesystem watching (`notify`), eliminating 30-second cold-start Python overhead.
- **30+ AI Coding Harnesses Supported**: Claude Code, Codex CLI, Gemini / Antigravity, Cursor, Zed, Sub2API, z.ai / GLM, Grok Build, Grok Bot, Doubao Work, Qoder suite, Hermes, ZCode, MiMoCode, OpenClaw, Pi, Prime Agent, WorkBuddy, CodeBuddy, DeepSeek Harness, OpenCode, Qwen Code, QwenWork, Devin, MiniMax Code, Kimi Code, Muse Code, Command Code, GitHub Copilot.
- **Modern Glassmorphism UI**: Dark obsidian (default) and crisp light themes with `tabular-nums` alignment, 6 time ranges, cost &amp; heatmap analytics, 7-day quota history curves, project trail explorer, and shareable PNG cards.
- **Privacy First, Zero Telemetry**: All local log parsing runs strictly on your machine, API keys stay in OS credential storage (Windows Credential Manager / macOS Keychain), and remote telemetry reporting is completely removed.

---

## Development

### Prerequisites
- Node.js 22+ &amp; `pnpm`
- Python 3.9+ (bundled automatically in release builds)
- Rust toolchain + platform C/WebView prerequisites (MSVC Build Tools + WebView2 on Windows; Xcode CLT on macOS)

```bash
pnpm install
pnpm dev          # Browser UI preview with local collector middleware
pnpm tauri dev    # Full native app with floating HUD, tray, and warm daemon
pnpm build        # TypeScript check + i18n guard + Vite bundle
pnpm test         # Frontend HUD telemetry unit tests
python -m unittest tests.test_daemon -v
cargo test --manifest-path src-tauri/Cargo.toml --lib
```

### Building Installers

- **Windows (`.exe` NSIS)**: Embed Python 3.12 embeddable + `zstandard` + `cryptography` into `src-tauri/python/` and run `pnpm tauri build --bundles nsis`.
- **macOS (`.dmg`)**: Place standalone Python + `zstandard` into `src-tauri/python/` (or rely on system `python3`) and run `pnpm tauri build --bundles dmg`.
- Tagging `v*` triggers [`.github/workflows/release.yml`](.github/workflows/release.yml) to build both Windows and macOS installers automatically.

---

## Acknowledgements &amp; License

TokPulse is built on top of the open-source collector, pricing catalog, and provider protocol implementations from [**Tokei** (`cclank/tokei`)](https://github.com/cclank/tokei) under the **MIT License**. See [LICENSE](LICENSE) for full details.
