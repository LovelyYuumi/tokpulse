//! First-launch onboarding state persisted in `~/.tokpulse/onboarding.json`.
//! Existing TokPulse users (who already have `~/.tokpulse/hud.json`) are silently migrated
//! so upgrades never interrupt them, while newcomers (including users migrating from Tokei
//! who only have `~/.tokei/`) see the guided welcome wizard once.

use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::store;

const ONBOARDING_FILE: &str = "onboarding.json";
const HUD_CONFIG_FILE: &str = "hud.json";
const ONBOARDING_VERSION: u32 = 1;

#[derive(Clone, Debug, Serialize, Deserialize)]
struct OnboardingRecord {
    completed: bool,
    #[serde(default)]
    version: u32,
    #[serde(default)]
    migrated: bool,
}

#[derive(Clone, Debug, Serialize)]
pub struct OnboardingStatus {
    pub should_show: bool,
}

pub struct OnboardingState(Mutex<bool>);

impl OnboardingState {
    /// MUST be called BEFORE `HudState::load()` or `hud::init_window()`, because it inspects
    /// whether `~/.tokpulse/hud.json` already existed prior to this launch.
    pub fn load() -> Self {
        Self(Mutex::new(resolve_should_show()))
    }

    pub fn should_show(&self) -> bool {
        *self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn mark_completed(&self) -> Result<(), String> {
        write_record(OnboardingRecord {
            completed: true,
            version: ONBOARDING_VERSION,
            migrated: false,
        })?;
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = false;
        Ok(())
    }
}

fn write_record(record: OnboardingRecord) -> Result<(), String> {
    let text = serde_json::to_string_pretty(&record).map_err(|e| e.to_string())?;
    store::write_tokpulse_file(ONBOARDING_FILE.into(), text)
}

fn resolve_should_show() -> bool {
    if let Ok(Some(raw)) = store::read_tokpulse_file(ONBOARDING_FILE.into()) {
        if let Ok(record) = serde_json::from_str::<OnboardingRecord>(&raw) {
            if record.completed {
                return false;
            }
        }
    }
    // Only check ~/.tokpulse/hud.json — never ~/.tokei/ — so Tokei users trying TokPulse
    // for the first time still get the guided welcome & theme picker.
    if matches!(store::read_tokpulse_file(HUD_CONFIG_FILE.into()), Ok(Some(_))) {
        let _ = write_record(OnboardingRecord {
            completed: true,
            version: ONBOARDING_VERSION,
            migrated: true,
        });
        return false;
    }
    true
}

#[tauri::command]
pub fn get_onboarding_status(state: tauri::State<'_, OnboardingState>) -> OnboardingStatus {
    OnboardingStatus {
        should_show: state.should_show(),
    }
}

#[tauri::command]
pub fn complete_onboarding(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, OnboardingState>,
) -> Result<(), String> {
    if window.label() != crate::panel::LABEL {
        return Err("Only the main window can complete onboarding".into());
    }
    state.mark_completed()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn with_temp_state_dir<F: FnOnce(&std::path::Path)>(name: &str, f: F) {
        static ENV_LOCK: Mutex<()> = Mutex::new(());
        let _guard = ENV_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let dir = std::env::temp_dir().join(format!(
            "tokpulse-onboarding-{name}-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        let prev = std::env::var_os("TOKPULSE_TEST_STATE_DIR");
        std::env::set_var("TOKPULSE_TEST_STATE_DIR", &dir);
        f(&dir);
        match prev {
            Some(v) => std::env::set_var("TOKPULSE_TEST_STATE_DIR", v),
            None => std::env::remove_var("TOKPULSE_TEST_STATE_DIR"),
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn fresh_install_shows_onboarding_and_completion_persists() {
        with_temp_state_dir("fresh", |dir| {
            let state = OnboardingState::load();
            assert!(state.should_show());
            state.mark_completed().unwrap();
            assert!(!state.should_show());
            let saved: OnboardingRecord =
                serde_json::from_str(&fs::read_to_string(dir.join(ONBOARDING_FILE)).unwrap())
                    .unwrap();
            assert!(saved.completed);
            assert!(!saved.migrated);
            assert!(!OnboardingState::load().should_show());
        });
    }

    #[test]
    fn existing_hud_json_migrates_silently_without_showing() {
        with_temp_state_dir("legacy", |dir| {
            fs::write(dir.join(HUD_CONFIG_FILE), "{}").unwrap();
            let state = OnboardingState::load();
            assert!(!state.should_show());
            let saved: OnboardingRecord =
                serde_json::from_str(&fs::read_to_string(dir.join(ONBOARDING_FILE)).unwrap())
                    .unwrap();
            assert!(saved.completed);
            assert!(saved.migrated);
        });
    }

    #[test]
    fn tokei_files_alone_do_not_suppress_onboarding() {
        with_temp_state_dir("tokei-only", |dir| {
            fs::write(dir.join("config.json"), "{}").unwrap();
            let state = OnboardingState::load();
            assert!(state.should_show());
        });
    }
}
