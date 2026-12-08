//! Shared usage snapshot store: main panel collects once, HUD capsule subscribes.

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, WebviewWindow};

#[derive(Clone, Default, Serialize, Deserialize)]
pub struct UsageState {
    pub usage: Option<Value>,
    pub error: Option<String>,
    pub updated_at: Option<u64>,
    pub refreshing: bool,
    #[serde(default)]
    pub source: Option<String>,
    /// Daily quota-burn summary computed by the panel; followers render it as-is.
    #[serde(default)]
    pub quota_daily: Option<Value>,
}

#[derive(Clone, Default, Serialize)]
pub struct UsageSnapshot {
    pub revision: u64,
    pub state: UsageState,
}

#[derive(Default)]
pub struct SnapshotStore(Mutex<UsageSnapshot>);

impl SnapshotStore {
    pub fn read(&self) -> UsageSnapshot {
        self.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    pub fn publish(&self, state: UsageState) -> UsageSnapshot {
        let mut current = self.0.lock().unwrap_or_else(|e| e.into_inner());
        current.revision += 1;
        current.state = state;
        current.clone()
    }
}

#[tauri::command]
pub fn get_usage_snapshot(store: tauri::State<'_, SnapshotStore>) -> UsageSnapshot {
    store.read()
}

#[tauri::command]
pub fn publish_usage_snapshot(
    app: AppHandle,
    window: WebviewWindow,
    store: tauri::State<'_, SnapshotStore>,
    snapshot: UsageState,
) -> Result<(), String> {
    if window.label() != crate::panel::LABEL {
        return Err("Only the main window can publish usage".into());
    }
    if snapshot
        .usage
        .as_ref()
        .is_some_and(|usage| !usage.is_object())
    {
        return Err("Usage must be a JSON object".into());
    }
    let latest = store.publish(snapshot);
    let _ = app.emit_to(crate::hud::HUD_LABEL, "tokpulse://usage-state", latest.clone());
    let _ = app.emit_to(crate::popover::LABEL, "tokpulse://usage-state", latest);
    Ok(())
}

#[tauri::command]
pub fn request_usage_refresh(app: AppHandle) -> Result<(), String> {
    app.emit_to(crate::panel::LABEL, "tokpulse://refresh", ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shared_snapshot_preserves_last_usage_while_refreshing_or_failing() {
        let store = SnapshotStore::default();
        assert_eq!(store.read().revision, 0);
        let usage = serde_json::json!({ "codex": { "tokens": 12345 } });
        let first = store.publish(UsageState {
            usage: Some(usage.clone()),
            updated_at: Some(1234),
            ..Default::default()
        });
        let next = store.publish(UsageState {
            usage: Some(usage.clone()),
            updated_at: Some(1234),
            refreshing: true,
            ..Default::default()
        });
        let failed = store.publish(UsageState {
            usage: Some(usage.clone()),
            updated_at: Some(1234),
            error: Some("offline".into()),
            refreshing: false,
            ..Default::default()
        });
        assert!(first.revision < next.revision && next.revision < failed.revision);
        assert_eq!(store.read().state.usage, Some(usage));
        assert_eq!(store.read().state.updated_at, Some(1234));
        assert!(!store.read().state.refreshing);
    }

    #[test]
    fn quota_daily_round_trips_and_defaults_to_none_for_older_payloads() {
        let legacy = serde_json::json!({
            "usage": { "codex": { "tokens": 1 } },
            "error": null,
            "updated_at": 42,
            "refreshing": false
        });
        let decoded: UsageState = serde_json::from_value(legacy).unwrap();
        assert!(decoded.quota_daily.is_none());

        let summary = serde_json::json!({ "generatedAt": 42, "tools": [] });
        let store = SnapshotStore::default();
        let snapshot = store.publish(UsageState {
            quota_daily: Some(summary.clone()),
            ..Default::default()
        });
        let encoded = serde_json::to_value(&snapshot).unwrap();
        assert_eq!(encoded["state"]["quota_daily"], summary);
    }
}
