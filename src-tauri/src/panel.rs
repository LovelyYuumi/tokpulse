//! Main dashboard window lifecycle & global shortcut management.

use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};

use crate::hud::{self, HudState};

pub const LABEL: &str = "panel";

pub fn show(app: &AppHandle) {
    crate::popover::hide(app, false);
    let Some(window) = app.get_webview_window(LABEL) else {
        return;
    };
    let _ = window.show();
    if window.is_minimized().unwrap_or(false) {
        let _ = window.unminimize();
    }
    #[cfg(windows)]
    {
        let _ = window.set_always_on_top(true);
        let _ = window.set_always_on_top(false);
    }
    let _ = window.set_focus();
    let _ = app.emit_to(LABEL, "tokpulse://panel-shown", ());
}

pub fn hide(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(LABEL) {
        if window.hide().is_ok() {
            let _ = app.emit_to(LABEL, "tokpulse://panel-hidden", ());
        }
    }
}

#[allow(dead_code)]
pub fn toggle(app: &AppHandle) {
    let Some(window) = app.get_webview_window(LABEL) else {
        return;
    };
    let visible = window.is_visible().unwrap_or(false);
    let minimized = window.is_minimized().unwrap_or(false);
    if visible && !minimized {
        hide(app);
    } else {
        show(app);
    }
}

#[tauri::command]
pub fn open_main_window(
    app: AppHandle,
    range: Option<String>,
    page: Option<String>,
) -> Result<(), String> {
    if range.as_deref().is_some_and(|range| {
        !["today", "yesterday", "week", "last_week", "month", "year"].contains(&range)
    }) {
        return Err("Unknown time range".into());
    }
    if page
        .as_deref()
        .is_some_and(|page| !matches!(page, "quotaHistory" | "dashboard"))
    {
        return Err("Unknown page".into());
    }
    show(&app);
    // 无 page 时保持旧负载（RangeKey | null），有 page 时发对象，panel 端两种都认。
    let payload = match page {
        Some(page) => serde_json::json!({ "range": range, "page": page }),
        None => serde_json::json!(range),
    };
    app.emit_to(LABEL, "tokpulse://open-home", payload)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn hide_main_window(app: AppHandle) {
    hide(&app);
}

pub fn register_shortcuts(app: &AppHandle) {
    let state = app.state::<HudState>();
    let cfg = state.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let _ = apply_shortcuts(app, &cfg.global_shortcut, &cfg.hud_shortcut);
}

fn apply_shortcuts(app: &AppHandle, panel_sc: &str, hud_sc: &str) -> Result<(), String> {
    let manager = app.global_shortcut();
    let _ = manager.unregister_all();

    let panel_trimmed = panel_sc.trim();
    if !panel_trimmed.is_empty() {
        let panel_key = panel_trimmed.to_string();
        manager
            .on_shortcut(panel_key.as_str(), |app, _shortcut, event| {
                if event.state == ShortcutState::Pressed {
                    crate::popover::toggle(app, None);
                }
            })
            .map_err(|e| format!("Failed to register panel shortcut ({panel_key}): {e}"))?;
    }

    let hud_trimmed = hud_sc.trim();
    if !hud_trimmed.is_empty() && hud_trimmed != panel_trimmed {
        let hud_key = hud_trimmed.to_string();
        manager
            .on_shortcut(hud_key.as_str(), |app, _shortcut, event| {
                if event.state == ShortcutState::Pressed {
                    let state = app.state::<HudState>();
                    let _ = hud::hud_toggle(app.clone(), state);
                }
            })
            .map_err(|e| format!("Failed to register HUD shortcut ({hud_key}): {e}"))?;
    }

    Ok(())
}

#[tauri::command]
pub fn set_global_shortcuts(
    app: AppHandle,
    state: tauri::State<'_, HudState>,
    global_shortcut: String,
    hud_shortcut: String,
) -> Result<hud::HudConfig, String> {
    let prev = state.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if let Err(err) = apply_shortcuts(&app, &global_shortcut, &hud_shortcut) {
        let _ = apply_shortcuts(&app, &prev.global_shortcut, &prev.hud_shortcut);
        return Err(err);
    }
    let mut next = prev;
    next.global_shortcut = global_shortcut.trim().to_string();
    next.hud_shortcut = hud_shortcut.trim().to_string();
    if let Ok(mut guard) = state.0.lock() {
        *guard = next.clone();
    }
    state.save_config(&next)?;
    let _ = app.emit("tokpulse://hud-state", &next);
    Ok(next)
}
