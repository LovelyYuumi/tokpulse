//! Floating HUD capsule window positioning, edge-docking, and state persistence.

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize};

use crate::placement::{clamp_position, default_hud_position, detect_dock_edge, resize_for_dock, Bounds};
use crate::store;

pub const HUD_LABEL: &str = "hud";
const HUD_CONFIG_FILE: &str = "hud.json";
const SNAP_THRESHOLD_LOGICAL: f64 = 24.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DockEdge {
    #[default]
    None,
    Left,
    Right,
    Top,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default)]
pub struct HudConfig {
    pub visible: bool,
    pub expanded: bool,
    pub dock_edge: DockEdge,
    pub x: Option<i32>,
    pub y: Option<i32>,
    pub auto_hide_docked: bool,
    pub auto_dock: bool,
    pub global_shortcut: String,
    pub hud_shortcut: String,
}

impl Default for HudConfig {
    fn default() -> Self {
        Self {
            visible: true,
            expanded: false,
            dock_edge: DockEdge::None,
            x: None,
            y: None,
            auto_hide_docked: true,
            auto_dock: true,
            global_shortcut: "CommandOrControl+Shift+T".into(),
            hud_shortcut: "CommandOrControl+Shift+H".into(),
        }
    }
}

pub struct HudState(pub Mutex<HudConfig>);

impl HudState {
    pub fn load() -> Self {
        let cfg = store::read_tokpulse_file(HUD_CONFIG_FILE.into())
            .ok()
            .flatten()
            .and_then(|s| serde_json::from_str::<HudConfig>(&s).ok())
            .unwrap_or_default();
        Self(Mutex::new(cfg))
    }

    pub fn save_config(&self, cfg: &HudConfig) -> Result<(), String> {
        let text = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
        store::write_tokpulse_file(HUD_CONFIG_FILE.into(), text)
    }
}

fn work_bounds(window: &tauri::WebviewWindow) -> Option<(Bounds, f64)> {
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())?;
    let work = monitor.work_area();
    Some((
        Bounds {
            x: work.position.x as f64,
            y: work.position.y as f64,
            width: work.size.width as f64,
            height: work.size.height as f64,
        },
        monitor.scale_factor(),
    ))
}

pub fn init_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window(HUD_LABEL) else {
        return;
    };
    #[cfg(target_os = "macos")]
    {
        let _ = window.set_visible_on_all_workspaces(true);
    }

    let state = app.state::<HudState>();
    let mut cfg = state.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let scale = window.scale_factor().unwrap_or(1.0);
    let phys_size = window
        .outer_size()
        .unwrap_or(PhysicalSize::new((316.0 * scale) as u32, (74.0 * scale) as u32));

    if let Some((work, mon_scale)) = work_bounds(&window) {
        let (x, y) = match (cfg.x, cfg.y) {
            (Some(px), Some(py)) => clamp_position(
                work,
                px as f64,
                py as f64,
                phys_size.width as f64,
                phys_size.height as f64,
            ),
            _ => default_hud_position(
                work,
                mon_scale,
                phys_size.width as f64,
                phys_size.height as f64,
            ),
        };
        cfg.x = Some(x);
        cfg.y = Some(y);
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }

    if cfg.visible {
        let _ = window.show();
    } else {
        let _ = window.hide();
    }

    if let Ok(mut guard) = state.0.lock() {
        *guard = cfg.clone();
    }
    let _ = state.save_config(&cfg);
}

#[tauri::command]
pub fn hud_get_state(state: tauri::State<'_, HudState>) -> HudConfig {
    state.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

#[tauri::command]
pub fn hud_set_visible(
    app: AppHandle,
    state: tauri::State<'_, HudState>,
    visible: bool,
) -> Result<HudConfig, String> {
    let mut cfg = state.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    cfg.visible = visible;
    if let Some(window) = app.get_webview_window(HUD_LABEL) {
        if visible {
            let _ = window.show();
        } else {
            let _ = window.hide();
        }
    }
    if let Ok(mut guard) = state.0.lock() {
        *guard = cfg.clone();
    }
    state.save_config(&cfg)?;
    let _ = app.emit("tokpulse://hud-state", &cfg);
    Ok(cfg)
}

#[tauri::command]
pub fn hud_toggle(app: AppHandle, state: tauri::State<'_, HudState>) -> Result<HudConfig, String> {
    let current = state.0.lock().unwrap_or_else(|e| e.into_inner()).visible;
    hud_set_visible(app, state, !current)
}

#[tauri::command]
pub fn hud_set_size(
    app: AppHandle,
    state: tauri::State<'_, HudState>,
    expanded: bool,
    width: f64,
    height: f64,
) -> Result<HudConfig, String> {
    let Some(window) = app.get_webview_window(HUD_LABEL) else {
        return Err("HUD window missing".into());
    };
    let mut cfg = state.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    cfg.expanded = expanded;

    let (work, scale) = work_bounds(&window).unwrap_or((
        Bounds {
            x: 0.0,
            y: 0.0,
            width: 1920.0,
            height: 1040.0,
        },
        window.scale_factor().unwrap_or(1.0),
    ));

    let cur_pos = window
        .outer_position()
        .unwrap_or(PhysicalPosition::new(cfg.x.unwrap_or(40), cfg.y.unwrap_or(40)));
    let cur_size = window
        .outer_size()
        .unwrap_or(PhysicalSize::new((316.0 * scale) as u32, (74.0 * scale) as u32));

    let new_w = (width * scale).round().max(16.0);
    let new_h = (height * scale).round().max(16.0);

    let (next_x, next_y) = resize_for_dock(
        work,
        cfg.dock_edge,
        cur_pos.x as f64,
        cur_pos.y as f64,
        cur_size.width as f64,
        cur_size.height as f64,
        new_w,
        new_h,
    );

    let _ = window.set_size(PhysicalSize::new(new_w as u32, new_h as u32));
    let _ = window.set_position(PhysicalPosition::new(next_x, next_y));

    cfg.x = Some(next_x);
    cfg.y = Some(next_y);
    if let Ok(mut guard) = state.0.lock() {
        *guard = cfg.clone();
    }
    let _ = state.save_config(&cfg);
    Ok(cfg)
}

#[tauri::command]
pub fn hud_snap_to_edge(
    app: AppHandle,
    state: tauri::State<'_, HudState>,
    auto_dock: Option<bool>,
) -> Result<HudConfig, String> {
    let Some(window) = app.get_webview_window(HUD_LABEL) else {
        return Err("HUD window missing".into());
    };
    let mut cfg = state.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if let Some(dock) = auto_dock {
        cfg.auto_dock = dock;
    }

    let Some((work, scale)) = work_bounds(&window) else {
        return Ok(cfg);
    };
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.outer_size().map_err(|e| e.to_string())?;

    let (edge, snapped_x, snapped_y) = detect_dock_edge(
        work,
        pos.x as f64,
        pos.y as f64,
        size.width as f64,
        size.height as f64,
        SNAP_THRESHOLD_LOGICAL * scale,
        cfg.auto_dock,
    );

    cfg.dock_edge = edge;
    cfg.x = Some(snapped_x);
    cfg.y = Some(snapped_y);

    let _ = window.set_position(PhysicalPosition::new(snapped_x, snapped_y));
    if let Ok(mut guard) = state.0.lock() {
        *guard = cfg.clone();
    }
    state.save_config(&cfg)?;
    let _ = app.emit("tokpulse://hud-state", &cfg);
    Ok(cfg)
}

#[tauri::command]
pub fn hud_undock(app: AppHandle, state: tauri::State<'_, HudState>) -> Result<HudConfig, String> {
    let Some(window) = app.get_webview_window(HUD_LABEL) else {
        return Err("HUD window missing".into());
    };
    let mut cfg = state.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    cfg.dock_edge = DockEdge::None;
    if let Some((work, scale)) = work_bounds(&window) {
        let pos = window
            .outer_position()
            .unwrap_or(PhysicalPosition::new(cfg.x.unwrap_or(40), cfg.y.unwrap_or(40)));
        let size = window
            .outer_size()
            .unwrap_or(PhysicalSize::new((316.0 * scale) as u32, (74.0 * scale) as u32));
        let inset = (28.0 * scale).round();
        let (x, y) = clamp_position(
            Bounds {
                x: work.x + inset,
                y: work.y + inset,
                width: (work.width - inset * 2.0).max(size.width as f64),
                height: (work.height - inset * 2.0).max(size.height as f64),
            },
            pos.x as f64,
            pos.y as f64,
            size.width as f64,
            size.height as f64,
        );
        cfg.x = Some(x);
        cfg.y = Some(y);
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
    if let Ok(mut guard) = state.0.lock() {
        *guard = cfg.clone();
    }
    state.save_config(&cfg)?;
    let _ = app.emit("tokpulse://hud-state", &cfg);
    Ok(cfg)
}

#[tauri::command]
pub fn hud_update_prefs(
    app: AppHandle,
    state: tauri::State<'_, HudState>,
    auto_dock: Option<bool>,
    auto_hide_docked: Option<bool>,
) -> Result<HudConfig, String> {
    let mut cfg = state.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    if let Some(v) = auto_dock {
        cfg.auto_dock = v;
        if !v {
            cfg.dock_edge = DockEdge::None;
        }
    }
    if let Some(v) = auto_hide_docked {
        cfg.auto_hide_docked = v;
    }
    if let Ok(mut guard) = state.0.lock() {
        *guard = cfg.clone();
    }
    state.save_config(&cfg)?;
    let _ = app.emit("tokpulse://hud-state", &cfg);
    Ok(cfg)
}
