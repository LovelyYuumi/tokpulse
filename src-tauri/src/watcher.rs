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
    stop: Arc<AtomicBool>,
}

impl Default for FsWatcherState {
    fn default() -> Self {
        Self {
            _watcher: Mutex::new(None),
            status: Mutex::new(WatcherStatus::default()),
            stop: Arc::new(AtomicBool::new(false)),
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
    let mut dirs = vec![
        home.join(".claude/projects"),
        home.join(".codex/sessions"),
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
        home.join(".local/share/muse/sessions"),
        home.join(".commandcode/projects"),
        home.join(".zcode/cli/db"),
        home.join(".minimax/v2/sqlite"),
    ];
    #[cfg(target_os = "macos")]
    dirs.push(home.join("Library/Caches/com.google.GeminiMacOS/Gemini"));
    if let Some(data_local) = dirs::data_local_dir() {
        dirs.push(data_local.join("opencode"));
    }
    dirs.into_iter().filter(|d| d.is_dir()).collect()
}

pub fn start(app: &AppHandle, state: &FsWatcherState) {
    let dirs = candidate_log_dirs();
    if dirs.is_empty() {
        return;
    }

    let pending_at = Arc::new(Mutex::new(None::<Instant>));
    let signal_at = Arc::clone(&pending_at);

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

    if watched_count == 0 {
        return;
    }

    let emit_app = app.clone();
    let stop_flag = Arc::clone(&state.stop);
    std::thread::spawn(move || {
        let debounce = Duration::from_millis(1800);
        while !stop_flag.load(Ordering::Relaxed) {
            std::thread::sleep(Duration::from_millis(400));
            let fire = {
                let mut guard = pending_at.lock().unwrap_or_else(|e| e.into_inner());
                if guard.is_some_and(|t| t.elapsed() >= debounce) {
                    *guard = None;
                    true
                } else {
                    false
                }
            };
            if fire {
                let _ = emit_app.emit_to(crate::panel::LABEL, "tokpulse://fs-activity", ());
            }
        }
    });
}
