//! Debounced filesystem watcher over AI coding harness session directories.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

#[derive(Clone, Default, Serialize)]
pub struct WatcherStatus {
    pub active: bool,
    pub watched_dirs: usize,
}

pub struct FsWatcherState {
    _watcher: Mutex<Option<RecommendedWatcher>>,
    status: Mutex<WatcherStatus>,
    stop: AtomicBool,
}

impl Default for FsWatcherState {
    fn default() -> Self {
        Self {
            _watcher: Mutex::new(None),
            status: Mutex::new(WatcherStatus::default()),
            stop: AtomicBool::new(false),
        }
    }
}

impl FsWatcherState {
    pub fn status(&self) -> WatcherStatus {
        self.status
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    pub fn stop(&self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Ok(mut guard) = self._watcher.lock() {
            *guard = None;
        }
    }
}

fn candidate_log_dirs() -> Vec<PathBuf> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    let codex_home = std::env::var_os("CODEX_HOME")
        .map(PathBuf::from)
        .filter(|path| path.is_absolute())
        .unwrap_or_else(|| home.join(".codex"));
    let mut dirs = vec![
        home.join(".claude/projects"),
        codex_home.join("sessions"),
        home.join(".gemini/antigravity-cli/conversations"),
        home.join(".gemini/antigravity/daemon"),
        home.join(".gemini/antigravity-ide/daemon"),
        home.join(".gemini/gemini-cli/conversations"),
        home.join(".kimi-code/sessions"),
        home.join(".kimi/sessions"),
        home.join(".qwen/usage"),
        home.join(".qoder/projects"),
        home.join(".qoder-cn/projects"),
        home.join(".hermes"),
        home.join(".pi/agent/sessions"),
        home.join(".omp/agent/sessions"),
        home.join(".workbuddy/projects"),
        home.join(".workbuddy-ai/projects"),
        home.join(".codebuddy/projects"),
        home.join(".dsh/sessions"),
        home.join(".local/share/opencode"),
        home.join(".local/share/deveco"),
        home.join(".local/share/muse/sessions"),
        home.join(".commandcode/projects"),
        home.join(".zcode/cli/db"),
        home.join(".minimax/v2/sqlite"),
    ];
    #[cfg(target_os = "macos")]
    dirs.push(home.join("Library/Caches/com.google.GeminiMacOS/Gemini"));
    if let Some(data_local) = dirs::data_local_dir() {
        dirs.push(data_local.join("opencode"));
        dirs.push(data_local.join("deveco"));
    }
    if let Some(data_dir) = dirs::data_dir() {
        dirs.push(data_dir.join("deveco"));
    }
    dirs.into_iter().filter(|d| d.is_dir()).collect()
}

pub fn start(app: &AppHandle, state: &FsWatcherState) {
    let pending_at = Arc::new(Mutex::new(None::<Instant>));
    watch_dirs(state, Arc::clone(&pending_at));
    // The hidden WebView can suspend its JS timers. Keep one native clock even
    // when there are no log directories, without starting another collector.
    let mut tick = Instant::now();
    let debounce = Duration::from_millis(1800);
    let period = Duration::from_secs(60);
    let sleep = if state.status().active {
        Duration::from_millis(400)
    } else {
        period
    };
    while !state.stop.load(Ordering::Relaxed) {
        std::thread::sleep(sleep);
        if state.stop.load(Ordering::Relaxed) {
            break;
        }
        let now = Instant::now();
        let fire = {
            let mut guard = pending_at.lock().unwrap_or_else(|e| e.into_inner());
            if guard.is_some_and(|t| now.saturating_duration_since(t) >= debounce) {
                *guard = None;
                true
            } else {
                false
            }
        };
        if fire {
            let _ = app.emit_to(crate::panel::LABEL, "tokpulse://fs-activity", ());
        }
        if now.duration_since(tick) >= period {
            tick = now;
            if !fire {
                let _ = app.emit_to(crate::panel::LABEL, "tokpulse://refresh", "periodic");
            }
        }
    }
}

fn watch_dirs(state: &FsWatcherState, signal_at: Arc<Mutex<Option<Instant>>>) {
    let dirs = candidate_log_dirs();
    if dirs.is_empty() {
        return;
    }

    let watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        if let Ok(event) = res {
            // Ignore other Gemini caches and SQLite's reader-maintained shared memory.
            if !event.paths.is_empty()
                && event.paths.iter().all(|p| {
                    p.components()
                        .any(|c| c.as_os_str() == "com.google.GeminiMacOS")
                        && !matches!(
                            p.file_name().and_then(|s| s.to_str()),
                            Some("ChatInfo2.store" | "ChatInfo2.store-wal")
                        )
                })
            {
                return;
            }
            if matches!(
                event.kind,
                notify::EventKind::Create(_) | notify::EventKind::Modify(_)
            ) {
                if let Ok(mut guard) = signal_at.lock() {
                    *guard = Some(Instant::now());
                }
            }
        }
    });

    let Ok(mut watcher) = watcher else {
        return;
    };

    let mut watched_count = 0usize;
    for dir in dirs {
        if watcher.watch(&dir, RecursiveMode::Recursive).is_ok() {
            watched_count += 1;
        }
    }

    if let Ok(mut guard) = state._watcher.lock() {
        *guard = Some(watcher);
    }
    if let Ok(mut st) = state.status.lock() {
        st.active = watched_count > 0;
        st.watched_dirs = watched_count;
    }
}
