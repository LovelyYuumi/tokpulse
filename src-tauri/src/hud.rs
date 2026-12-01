//! Floating HUD capsule window positioning, edge-docking, and state persistence.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WindowEvent};

use crate::placement::{
    clamp_position, default_hud_position, detect_dock_edge_with_insets, point_in_rect,
    resize_for_dock, Bounds, EdgeInsets,
};
use crate::store;

pub const HUD_LABEL: &str = "hud";
const HUD_CONFIG_FILE: &str = "hud.json";
const SNAP_THRESHOLD_LOGICAL: f64 = 36.0;

// HUD转为NSPanel（Tokei同款），才能跨所有Space/全屏显示；普通NSWindow在release模式不跨Space。
#[cfg(target_os = "macos")]
tauri_nspanel::tauri_panel! {
    panel!(HudPanel {
        config: {
            can_become_key_window: false,
            can_become_main_window: false,
            is_floating_panel: true,
            hides_on_deactivate: false,
            becomes_key_only_if_needed: true
        }
    })
}

struct HudMoveTracker {
    programmatic: Mutex<Option<(Instant, i32, i32)>>,
    move_seq: AtomicU64,
    settle_scheduled: AtomicBool,
}

impl HudMoveTracker {
    fn new() -> Self {
        Self {
            programmatic: Mutex::new(None),
            move_seq: AtomicU64::new(0),
            settle_scheduled: AtomicBool::new(false),
        }
    }
}

fn move_tracker() -> &'static HudMoveTracker {
    static TRACKER: OnceLock<HudMoveTracker> = OnceLock::new();
    TRACKER.get_or_init(HudMoveTracker::new)
}

fn mark_programmatic_move(x: i32, y: i32) {
    if let Ok(mut guard) = move_tracker().programmatic.lock() {
        *guard = Some((Instant::now(), x, y));
    }
}

fn is_programmatic_move(px: i32, py: i32) -> bool {
    let Ok(guard) = move_tracker().programmatic.lock() else {
        return false;
    };
    let Some((ts, mx, my)) = *guard else {
        return false;
    };
    let elapsed = ts.elapsed();
    if elapsed < Duration::from_millis(120) {
        return true;
    }
    elapsed < Duration::from_millis(280) && (px - mx).abs() <= 4 && (py - my).abs() <= 4
}

fn is_left_mouse_down() -> bool {
    #[cfg(target_os = "macos")]
    {
        use tauri_nspanel::objc2_app_kit::NSEvent;
        return (NSEvent::pressedMouseButtons() & 1) != 0;
    }
    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
        // High-order bit indicates the physical mouse button is currently down.
        return unsafe { (GetAsyncKeyState(VK_LBUTTON as i32) as u16 & 0x8000) != 0 };
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        false
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DockEdge {
    #[default]
    None,
    Left,
    Right,
    Top,
}

pub const DEFAULT_PANEL_SHORTCUT: &str = "CommandOrControl+P";
pub const DEFAULT_HUD_SHORTCUT: &str = "CommandOrControl+Shift+H";
const LEGACY_PANEL_SHORTCUT: &str = "CommandOrControl+Shift+T";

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
    pub locked: bool,
    pub global_shortcut: String,
    pub hud_shortcut: String,
    /// 内建快捷键默认值版本；0 表示旧版配置，加载时做一次性迁移。
    /// 字段级 default 覆盖容器级 default，确保旧文件缺失该字段时读为 0。
    #[serde(default)]
    pub shortcuts_version: u32,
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
            locked: false,
            global_shortcut: DEFAULT_PANEL_SHORTCUT.into(),
            hud_shortcut: DEFAULT_HUD_SHORTCUT.into(),
            shortcuts_version: 1,
        }
    }
}

fn normalize_shortcuts(cfg: &mut HudConfig) -> bool {
    if cfg.shortcuts_version >= 1 {
        return false;
    }
    if cfg.global_shortcut.trim() == LEGACY_PANEL_SHORTCUT {
        cfg.global_shortcut = DEFAULT_PANEL_SHORTCUT.into();
    }
    cfg.shortcuts_version = 1;
    true
}

pub struct HudState(pub Mutex<HudConfig>);

impl HudState {
    pub fn load() -> Self {
        let mut cfg = store::read_tokpulse_file(HUD_CONFIG_FILE.into())
            .ok()
            .flatten()
            .and_then(|s| serde_json::from_str::<HudConfig>(&s).ok())
            .unwrap_or_default();
        if normalize_shortcuts(&mut cfg) {
            if let Ok(text) = serde_json::to_string_pretty(&cfg) {
                let _ = store::write_tokpulse_file(HUD_CONFIG_FILE.into(), text);
            }
        }
        Self(Mutex::new(cfg))
    }

    pub fn save_config(&self, cfg: &HudConfig) -> Result<(), String> {
        let text = serde_json::to_string_pretty(cfg).map_err(|e| e.to_string())?;
        store::write_tokpulse_file(HUD_CONFIG_FILE.into(), text)
    }
}

fn work_bounds(window: &tauri::WebviewWindow) -> Option<(Bounds, f64, EdgeInsets)> {
    let monitor = window
        .current_monitor()
        .ok()
        .flatten()
        .or_else(|| window.primary_monitor().ok().flatten())?;
    let work = monitor.work_area();
    #[cfg(target_os = "macos")]
    let (bounds_x, bounds_w, insets) = {
        let mon_x = monitor.position().x;
        let mon_w = monitor.size().width as i32;
        let work_x = work.position.x;
        let work_w = work.size.width as i32;
        (
            mon_x as f64,
            monitor.size().width as f64,
            EdgeInsets {
                left: (work_x - mon_x).max(0) as f64,
                right: ((mon_x + mon_w) - (work_x + work_w)).max(0) as f64,
            },
        )
    };
    #[cfg(not(target_os = "macos"))]
    let (bounds_x, bounds_w, insets) = (
        work.position.x as f64,
        work.size.width as f64,
        EdgeInsets::default(),
    );
    Some((
        Bounds {
            x: bounds_x,
            y: work.position.y as f64,
            width: bounds_w,
            height: work.size.height as f64,
        },
        monitor.scale_factor(),
        insets,
    ))
}

#[cfg(windows)]
pub(crate) fn apply_windows_tool_window(window: &tauri::WebviewWindow) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongW, SetWindowLongW, SetWindowPos, GWL_EXSTYLE, SWP_FRAMECHANGED,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_EX_APPWINDOW, WS_EX_TOOLWINDOW,
    };
    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    let raw = hwnd.0 as _;
    unsafe {
        let ex = GetWindowLongW(raw, GWL_EXSTYLE);
        let next = (ex | WS_EX_TOOLWINDOW as i32) & !(WS_EX_APPWINDOW as i32);
        if next != ex {
            SetWindowLongW(raw, GWL_EXSTYLE, next);
            SetWindowPos(
                raw,
                std::ptr::null_mut(),
                0,
                0,
                0,
                0,
                SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            );
        }
    }
}

#[cfg(target_os = "macos")]
fn hud_collection_behavior() -> tauri_nspanel::objc2_app_kit::NSWindowCollectionBehavior {
    use tauri_nspanel::objc2_app_kit::NSWindowCollectionBehavior;
    NSWindowCollectionBehavior::CanJoinAllSpaces
        | NSWindowCollectionBehavior::FullScreenAuxiliary
        | NSWindowCollectionBehavior::IgnoresCycle
}

#[cfg(target_os = "macos")]
fn configure_hud_panel(panel: &tauri_nspanel::PanelHandle<tauri::Wry>) {
    use tauri_nspanel::objc2_app_kit::NSWindowStyleMask;
    use tauri_nspanel::PanelLevel;
    if let Err(err) = panel.add_style_mask(NSWindowStyleMask::NonactivatingPanel) {
        eprintln!("TokPulse HUD styleMask failed: {err}");
    }
    panel.set_floating_panel(true);
    panel.set_hides_on_deactivate(false);
    panel.set_has_shadow(false);
    panel.set_released_when_closed(false);
    panel.set_level(PanelLevel::Status.value());
    panel.set_collection_behavior(hud_collection_behavior());
}

fn show_hud_native(app: &AppHandle, window: &tauri::WebviewWindow) {
    #[cfg(target_os = "macos")]
    {
        use tauri_nspanel::{ManagerExt, PanelLevel};
        if let Ok(panel) = app.get_webview_panel(HUD_LABEL) {
            panel.set_level(PanelLevel::Status.value());
            panel.set_collection_behavior(hud_collection_behavior());
            panel.show();
            return;
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
    let _ = window.show();
}

fn hide_hud_native(app: &AppHandle, window: &tauri::WebviewWindow) {
    #[cfg(target_os = "macos")]
    {
        use tauri_nspanel::ManagerExt;
        if let Ok(panel) = app.get_webview_panel(HUD_LABEL) {
            panel.hide();
            return;
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
    let _ = window.hide();
}

pub fn diagnostics(app: &AppHandle) -> serde_json::Value {
    let visible = app
        .get_webview_window(HUD_LABEL)
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false);
    #[cfg(target_os = "macos")]
    {
        use tauri_nspanel::objc2_app_kit::{NSWindowCollectionBehavior, NSWindowStyleMask};
        use tauri_nspanel::ManagerExt;
        if let Ok(panel) = app.get_webview_panel(HUD_LABEL) {
            let ns_panel = panel.as_panel();
            let style = ns_panel.styleMask();
            let behavior = ns_panel.collectionBehavior();
            return serde_json::json!({
                "panel": true,
                "level": ns_panel.level(),
                "style_mask": style.bits(),
                "nonactivating": style.contains(NSWindowStyleMask::NonactivatingPanel),
                "collection_behavior": behavior.bits(),
                "all_spaces": behavior.contains(NSWindowCollectionBehavior::CanJoinAllSpaces),
                "fullscreen_aux": behavior.contains(NSWindowCollectionBehavior::FullScreenAuxiliary),
                "visible": panel.is_visible(),
            });
        }
        return serde_json::json!({
            "panel": false,
            "visible": visible,
        });
    }
    #[cfg(windows)]
    {
        return serde_json::json!({
            "tool_window": true,
            "visible": visible,
        });
    }
    #[cfg(not(any(target_os = "macos", windows)))]
    {
        serde_json::json!({
            "visible": visible,
        })
    }
}

pub fn init_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window(HUD_LABEL) else {
        return;
    };
    #[cfg(target_os = "macos")]
    {
        use tauri_nspanel::WebviewWindowExt;
        match window.to_panel::<HudPanel>() {
            Ok(panel) => configure_hud_panel(&panel),
            Err(_) => {
                let _ = window.set_visible_on_all_workspaces(true);
            }
        }
    }
    #[cfg(windows)]
    apply_windows_tool_window(&window);

    let state = app.state::<HudState>();
    let mut cfg = state.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let scale = window.scale_factor().unwrap_or(1.0);
    let phys_size = window
        .outer_size()
        .unwrap_or(PhysicalSize::new((408.0 * scale) as u32, (52.0 * scale) as u32));

    if let Some((work, mon_scale, _insets)) = work_bounds(&window) {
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
        mark_programmatic_move(x, y);
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }

    if cfg.visible {
        show_hud_native(app, &window);
    } else {
        hide_hud_native(app, &window);
    }

    if let Ok(mut guard) = state.0.lock() {
        *guard = cfg.clone();
    }
    let _ = state.save_config(&cfg);

    let handle = app.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Moved(pos) = event {
            on_hud_moved(&handle, pos.x, pos.y);
        }
    });
}

fn on_hud_moved(app: &AppHandle, px: i32, py: i32) {
    if is_programmatic_move(px, py) {
        return;
    }

    // If user starts dragging away from a docked edge, clear dock_edge immediately
    // so auto-peek does not snap the capsule back while dragging or right after release.
    if let Some(window) = app.get_webview_window(HUD_LABEL) {
        let state = app.state::<HudState>();
        let mut cleared_dock: Option<HudConfig> = None;
        if let Ok(mut guard) = state.0.lock() {
            if !guard.locked && guard.dock_edge != DockEdge::None {
                if let Some((work, scale, insets)) = work_bounds(&window) {
                    let threshold = SNAP_THRESHOLD_LOGICAL * scale;
                    let size = window.outer_size().unwrap_or(PhysicalSize::new(
                        (408.0 * scale) as u32,
                        (52.0 * scale) as u32,
                    ));
                    let left_edge = match guard.dock_edge {
                        DockEdge::Left => (px as f64 - work.x).abs() > threshold + insets.left,
                        DockEdge::Right => {
                            ((work.x + work.width) - (px as f64 + size.width as f64)).abs()
                                > threshold + insets.right
                        }
                        DockEdge::Top => (py as f64 - work.y).abs() > threshold,
                        DockEdge::None => false,
                    };
                    if left_edge {
                        guard.dock_edge = DockEdge::None;
                        guard.x = Some(px);
                        guard.y = Some(py);
                        cleared_dock = Some(guard.clone());
                    }
                }
            }
        }
        if let Some(cfg) = cleared_dock {
            let _ = app.emit("tokpulse://hud-state", &cfg);
        }
    }

    let tracker = move_tracker();
    tracker.move_seq.fetch_add(1, Ordering::SeqCst);
    if tracker
        .settle_scheduled
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_ok()
    {
        let app_clone = app.clone();
        std::thread::spawn(move || {
            let tracker = move_tracker();
            loop {
                let seq_before = tracker.move_seq.load(Ordering::SeqCst);
                std::thread::sleep(Duration::from_millis(220));
                if is_left_mouse_down() {
                    continue;
                }
                if tracker.move_seq.load(Ordering::SeqCst) != seq_before {
                    continue;
                }
                tracker.settle_scheduled.store(false, Ordering::SeqCst);
                if tracker.move_seq.load(Ordering::SeqCst) != seq_before
                    && tracker
                        .settle_scheduled
                        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                        .is_ok()
                {
                    continue;
                }
                break;
            }
            finalize_after_move(&app_clone);
        });
    }
}

fn finalize_after_move(app: &AppHandle) {
    let Some(window) = app.get_webview_window(HUD_LABEL) else {
        return;
    };
    let Some((work, scale, insets)) = work_bounds(&window) else {
        return;
    };
    let Ok(pos) = window.outer_position() else {
        return;
    };
    let Ok(size) = window.outer_size() else {
        return;
    };

    let state = app.state::<HudState>();
    let mut cfg = state.0.lock().unwrap_or_else(|e| e.into_inner()).clone();
    let (edge, snapped_x, snapped_y) = detect_dock_edge_with_insets(
        work,
        pos.x as f64,
        pos.y as f64,
        size.width as f64,
        size.height as f64,
        SNAP_THRESHOLD_LOGICAL * scale,
        cfg.auto_dock && !cfg.locked,
        insets,
    );

    cfg.dock_edge = if cfg.locked { DockEdge::None } else { edge };
    cfg.x = Some(snapped_x);
    cfg.y = Some(snapped_y);

    if (snapped_x, snapped_y) != (pos.x, pos.y) {
        mark_programmatic_move(snapped_x, snapped_y);
        let _ = window.set_position(PhysicalPosition::new(snapped_x, snapped_y));
    }

    if let Ok(mut guard) = state.0.lock() {
        *guard = cfg.clone();
    }
    let _ = state.save_config(&cfg);
    let _ = app.emit("tokpulse://hud-state", &cfg);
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
            show_hud_native(&app, &window);
        } else {
            hide_hud_native(&app, &window);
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

    let (work, scale, _insets) = work_bounds(&window).unwrap_or((
        Bounds {
            x: 0.0,
            y: 0.0,
            width: 1920.0,
            height: 1040.0,
        },
        window.scale_factor().unwrap_or(1.0),
        EdgeInsets::default(),
    ));

    let cur_pos = window
        .outer_position()
        .unwrap_or(PhysicalPosition::new(cfg.x.unwrap_or(40), cfg.y.unwrap_or(40)));
    let cur_size = window
        .outer_size()
        .unwrap_or(PhysicalSize::new((408.0 * scale) as u32, (52.0 * scale) as u32));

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

    mark_programmatic_move(next_x, next_y);
    let growing = new_w > cur_size.width as f64 || new_h > cur_size.height as f64;
    if growing {
        let _ = window.set_position(PhysicalPosition::new(next_x, next_y));
        let _ = window.set_size(PhysicalSize::new(new_w as u32, new_h as u32));
        let _ = window.set_position(PhysicalPosition::new(next_x, next_y));
    } else {
        let _ = window.set_size(PhysicalSize::new(new_w as u32, new_h as u32));
        let _ = window.set_position(PhysicalPosition::new(next_x, next_y));
    }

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

    let Some((work, scale, insets)) = work_bounds(&window) else {
        return Ok(cfg);
    };
    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.outer_size().map_err(|e| e.to_string())?;

    let (edge, snapped_x, snapped_y) = detect_dock_edge_with_insets(
        work,
        pos.x as f64,
        pos.y as f64,
        size.width as f64,
        size.height as f64,
        SNAP_THRESHOLD_LOGICAL * scale,
        cfg.auto_dock && !cfg.locked,
        insets,
    );

    cfg.dock_edge = if cfg.locked { DockEdge::None } else { edge };
    cfg.x = Some(snapped_x);
    cfg.y = Some(snapped_y);

    if (snapped_x, snapped_y) != (pos.x, pos.y) {
        mark_programmatic_move(snapped_x, snapped_y);
        let _ = window.set_position(PhysicalPosition::new(snapped_x, snapped_y));
    }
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
    if let Some((work, scale, _insets)) = work_bounds(&window) {
        let pos = window
            .outer_position()
            .unwrap_or(PhysicalPosition::new(cfg.x.unwrap_or(40), cfg.y.unwrap_or(40)));
        let size = window
            .outer_size()
            .unwrap_or(PhysicalSize::new((408.0 * scale) as u32, (52.0 * scale) as u32));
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
        mark_programmatic_move(x, y);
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
    locked: Option<bool>,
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
    if let Some(v) = locked {
        cfg.locked = v;
        if v {
            cfg.dock_edge = DockEdge::None;
            if let Some(window) = app.get_webview_window(HUD_LABEL) {
                if let (Some((work, _, _)), Ok(pos), Ok(size)) = (
                    work_bounds(&window),
                    window.outer_position(),
                    window.outer_size(),
                ) {
                    let (cx, cy) = clamp_position(
                        work,
                        pos.x as f64,
                        pos.y as f64,
                        size.width as f64,
                        size.height as f64,
                    );
                    cfg.x = Some(cx);
                    cfg.y = Some(cy);
                }
            }
        }
    }
    if let Ok(mut guard) = state.0.lock() {
        *guard = cfg.clone();
    }
    state.save_config(&cfg)?;
    let _ = app.emit("tokpulse://hud-state", &cfg);
    Ok(cfg)
}

#[derive(Deserialize)]
pub struct HudContextLabels {
    pub switch_mode: String,
    pub toggle_lock: String,
    pub toggle_expand: String,
    pub open_popover: String,
    pub open_panel: String,
    pub hide_hud: String,
}

#[tauri::command]
pub fn hud_show_context_menu(
    app: AppHandle,
    window: tauri::WebviewWindow,
    labels: HudContextLabels,
) -> Result<(), String> {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};

    let switch_mode = MenuItem::with_id(&app, "hud_ctx_mode", labels.switch_mode, true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let toggle_lock = MenuItem::with_id(&app, "hud_ctx_lock", labels.toggle_lock, true, None::<&str>)
        .map_err(|e| e.to_string())?;
    let toggle_expand =
        MenuItem::with_id(&app, "hud_ctx_expand", labels.toggle_expand, true, None::<&str>)
            .map_err(|e| e.to_string())?;
    let sep1 = PredefinedMenuItem::separator(&app).map_err(|e| e.to_string())?;
    let open_popover =
        MenuItem::with_id(&app, "hud_ctx_popover", labels.open_popover, true, None::<&str>)
            .map_err(|e| e.to_string())?;
    let open_panel =
        MenuItem::with_id(&app, "hud_ctx_panel", labels.open_panel, true, None::<&str>)
            .map_err(|e| e.to_string())?;
    let sep2 = PredefinedMenuItem::separator(&app).map_err(|e| e.to_string())?;
    let hide_hud = MenuItem::with_id(&app, "hud_ctx_hide", labels.hide_hud, true, None::<&str>)
        .map_err(|e| e.to_string())?;

    let menu = Menu::with_items(
        &app,
        &[
            &switch_mode,
            &toggle_lock,
            &toggle_expand,
            &sep1,
            &open_popover,
            &open_panel,
            &sep2,
            &hide_hud,
        ],
    )
    .map_err(|e| e.to_string())?;

    window.popup_menu(&menu).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn hud_is_cursor_inside(app: AppHandle) -> bool {
    if is_left_mouse_down() {
        return true;
    }
    let Some(window) = app.get_webview_window(HUD_LABEL) else {
        return false;
    };
    let (Ok(pos), Ok(size), Ok(cursor)) = (
        window.outer_position(),
        window.outer_size(),
        window.cursor_position(),
    ) else {
        return true;
    };
    let win_scale = window.scale_factor().unwrap_or(1.0).max(0.5);
    #[cfg(target_os = "macos")]
    {
        let primary_scale = window
            .primary_monitor()
            .ok()
            .flatten()
            .map(|m| m.scale_factor())
            .unwrap_or(win_scale)
            .max(0.5);
        point_in_rect(
            cursor.x / primary_scale,
            cursor.y / primary_scale,
            pos.x as f64 / win_scale,
            pos.y as f64 / win_scale,
            size.width as f64 / win_scale,
            size.height as f64 / win_scale,
            6.0,
        )
    }
    #[cfg(not(target_os = "macos"))]
    {
        point_in_rect(
            cursor.x,
            cursor.y,
            pos.x as f64,
            pos.y as f64,
            size.width as f64,
            size.height as f64,
            6.0 * win_scale,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_hud_json_defaults_locked_to_false() {
        let raw = r#"{
            "visible": true,
            "expanded": false,
            "dock_edge": "right",
            "x": 1892,
            "y": 186,
            "auto_hide_docked": true,
            "auto_dock": true,
            "global_shortcut": "CommandOrControl+Shift+T",
            "hud_shortcut": "CommandOrControl+Shift+H"
        }"#;
        let cfg: HudConfig = serde_json::from_str(raw).expect("parse legacy hud.json");
        assert!(!cfg.locked);
        assert_eq!(cfg.dock_edge, DockEdge::Right);
        assert_eq!(cfg.x, Some(1892));
    }

    #[test]
    fn legacy_default_shortcut_migrates_to_cmd_p_once() {
        let raw = r#"{
            "global_shortcut": "CommandOrControl+Shift+T",
            "hud_shortcut": "CommandOrControl+Shift+H"
        }"#;
        let mut cfg: HudConfig = serde_json::from_str(raw).expect("parse legacy hud.json");
        assert_eq!(cfg.shortcuts_version, 0);
        assert!(normalize_shortcuts(&mut cfg));
        assert_eq!(cfg.global_shortcut, DEFAULT_PANEL_SHORTCUT);
        assert_eq!(cfg.shortcuts_version, 1);
        assert!(!normalize_shortcuts(&mut cfg));

        // 迁移完成后，用户手动设回旧组合键不应再被覆盖
        cfg.global_shortcut = "CommandOrControl+Shift+T".into();
        assert!(!normalize_shortcuts(&mut cfg));
        assert_eq!(cfg.global_shortcut, "CommandOrControl+Shift+T");
    }
}
