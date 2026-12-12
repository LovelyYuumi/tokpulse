//! Compact status-bar / system-tray popover lifecycle and placement.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, Rect, WindowEvent};

use crate::placement::{position_popover_near_tray, Bounds};

pub const LABEL: &str = "popover";
const WIDTH_LOGICAL: f64 = 740.0;
const HEIGHT_LOGICAL: f64 = 590.0;
const MAX_HEIGHT_LOGICAL: f64 = 752.0;
const MIN_HEIGHT_LOGICAL: f64 = 380.0;

#[cfg(target_os = "macos")]
tauri_nspanel::tauri_panel! {
    panel!(PopoverPanel {
        config: {
            can_become_key_window: true,
            can_become_main_window: false,
            is_floating_panel: true,
            hides_on_deactivate: false,
            becomes_key_only_if_needed: false
        }
    })
}

#[derive(Default)]
struct PopoverSession {
    last_shown_at: Option<Instant>,
    last_hidden_at: Option<Instant>,
    tray_rect: Option<Rect>,
}

#[derive(Default)]
pub struct PopoverState(Mutex<PopoverSession>);

#[cfg(target_os = "macos")]
fn popover_collection_behavior() -> tauri_nspanel::objc2_app_kit::NSWindowCollectionBehavior {
    use tauri_nspanel::objc2_app_kit::NSWindowCollectionBehavior;
    NSWindowCollectionBehavior::CanJoinAllSpaces
        | NSWindowCollectionBehavior::FullScreenAuxiliary
        | NSWindowCollectionBehavior::IgnoresCycle
}

#[cfg(target_os = "macos")]
fn configure_popover_panel(panel: &tauri_nspanel::PanelHandle<tauri::Wry>) {
    use tauri_nspanel::objc2_app_kit::NSWindowStyleMask;
    use tauri_nspanel::PanelLevel;
    if let Err(err) = panel.add_style_mask(NSWindowStyleMask::NonactivatingPanel) {
        eprintln!("TokPulse Popover styleMask failed: {err}");
    }
    panel.set_floating_panel(true);
    panel.set_hides_on_deactivate(false);
    panel.set_released_when_closed(false);
    panel.set_has_shadow(true);
    panel.set_level(PanelLevel::Status.value() + 1);
    panel.set_collection_behavior(popover_collection_behavior());
}

pub fn init_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window(LABEL) else {
        return;
    };

    #[cfg(target_os = "macos")]
    {
        use tauri_nspanel::WebviewWindowExt;
        match window.to_panel::<PopoverPanel>() {
            Ok(panel) => configure_popover_panel(&panel),
            Err(err) => eprintln!("TokPulse Popover to_panel failed: {err}"),
        }
    }
    #[cfg(windows)]
    crate::hud::apply_windows_tool_window(&window);

    let handle = app.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            hide(&handle, false);
        }
        WindowEvent::Focused(false) => {
            let ignore_blur = handle.try_state::<PopoverState>().is_some_and(|state| {
                state
                    .0
                    .lock()
                    .ok()
                    .and_then(|timing| timing.last_shown_at)
                    .is_some_and(|ts| ts.elapsed() < Duration::from_millis(160))
            });
            if !ignore_blur {
                hide(&handle, true);
            }
        }
        _ => {}
    });
}

fn rect_to_bounds(rect: Rect, scale: f64) -> Bounds {
    let pos = rect.position.to_physical::<f64>(scale);
    let size = rect.size.to_physical::<f64>(scale);
    Bounds {
        x: pos.x,
        y: pos.y,
        width: size.width,
        height: size.height,
    }
}

fn monitor_bounds(mon: &tauri::Monitor) -> (Bounds, Bounds, f64) {
    let pos = mon.position();
    let size = mon.size();
    let work = mon.work_area();
    (
        Bounds {
            x: pos.x as f64,
            y: pos.y as f64,
            width: size.width as f64,
            height: size.height as f64,
        },
        Bounds {
            x: work.position.x as f64,
            y: work.position.y as f64,
            width: work.size.width as f64,
            height: work.size.height as f64,
        },
        mon.scale_factor(),
    )
}

fn pick_monitor(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
    tray_rect: Option<Rect>,
) -> Option<(Bounds, Bounds, f64, Option<Bounds>)> {
    if let Some(rect) = tray_rect {
        if let Ok(monitors) = app.available_monitors() {
            for mon in &monitors {
                let (mb, wb, scale) = monitor_bounds(mon);
                let tb = rect_to_bounds(rect, scale);
                let cx = tb.x + tb.width / 2.0;
                let cy = tb.y + tb.height / 2.0;
                if cx >= mb.x && cx <= mb.x + mb.width && cy >= mb.y && cy <= mb.y + mb.height {
                    return Some((mb, wb, scale, Some(tb)));
                }
            }
        }
    }

    let mon = window
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| window.current_monitor().ok().flatten())?;
    let (mb, wb, scale) = monitor_bounds(&mon);
    let tb = tray_rect.map(|r| rect_to_bounds(r, scale));
    Some((mb, wb, scale, tb))
}

fn position_popover(
    app: &AppHandle,
    window: &tauri::WebviewWindow,
    tray_rect: Option<Rect>,
    height: f64,
) {
    let Some((mon, work, scale, tray_bounds)) = pick_monitor(app, window, tray_rect) else {
        return;
    };
    let win_w = (WIDTH_LOGICAL * scale).round();
    let pref_h = (height.clamp(HEIGHT_LOGICAL, MAX_HEIGHT_LOGICAL) * scale).round();
    let min_h = (MIN_HEIGHT_LOGICAL * scale).round();
    let (x, y, final_h) = position_popover_near_tray(
        mon,
        work,
        tray_bounds,
        win_w,
        pref_h,
        min_h,
        scale,
        cfg!(windows),
    );
    let _ = window.set_size(PhysicalSize::new(win_w.max(1.0) as u32, final_h));
    let _ = window.set_position(PhysicalPosition::new(x, y));
}

fn is_visible(app: &AppHandle) -> bool {
    #[cfg(target_os = "macos")]
    {
        use tauri_nspanel::ManagerExt;
        if let Ok(panel) = app.get_webview_panel(LABEL) {
            return panel.is_visible();
        }
    }
    app.get_webview_window(LABEL)
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false)
}

pub fn show(app: &AppHandle, tray_rect: Option<Rect>) {
    let Some(window) = app.get_webview_window(LABEL) else {
        return;
    };
    let effective_rect = tray_rect.or_else(|| {
        app.tray_by_id("main")
            .and_then(|tray| tray.rect().ok().flatten())
    });
    position_popover(app, &window, effective_rect, HEIGHT_LOGICAL);

    if let Some(state) = app.try_state::<PopoverState>() {
        if let Ok(mut session) = state.0.lock() {
            session.tray_rect = effective_rect;
            session.last_shown_at = Some(Instant::now());
            session.last_hidden_at = None;
        }
    }

    #[cfg(target_os = "macos")]
    {
        use tauri_nspanel::{ManagerExt, PanelLevel};
        if let Ok(panel) = app.get_webview_panel(LABEL) {
            panel.set_level(PanelLevel::Status.value() + 1);
            panel.set_collection_behavior(popover_collection_behavior());
            panel.show_and_make_key();
        } else {
            let _ = window.show();
            let _ = window.set_focus();
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = window.show();
        if window.is_minimized().unwrap_or(false) {
            let _ = window.unminimize();
        }
        let _ = window.set_focus();
    }

    let _ = app.emit_to(LABEL, "tokpulse://popover-shown", ());
    let _ = app.emit_to(crate::panel::LABEL, "tokpulse://refresh", "popover-open");
}

pub fn hide(app: &AppHandle, from_blur: bool) {
    if from_blur {
        if let Some(state) = app.try_state::<PopoverState>() {
            if let Ok(mut timing) = state.0.lock() {
                timing.last_hidden_at = Some(Instant::now());
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        use tauri_nspanel::ManagerExt;
        if let Ok(panel) = app.get_webview_panel(LABEL) {
            panel.hide();
            let _ = app.emit_to(LABEL, "tokpulse://popover-hidden", ());
            return;
        }
    }
    if let Some(window) = app.get_webview_window(LABEL) {
        if window.hide().is_ok() {
            let _ = app.emit_to(LABEL, "tokpulse://popover-hidden", ());
        }
    }
}

pub fn toggle(app: &AppHandle, tray_rect: Option<Rect>) {
    if is_visible(app) {
        hide(app, false);
        return;
    }

    if let Some(state) = app.try_state::<PopoverState>() {
        if let Ok(mut timing) = state.0.lock() {
            let skip_reopen = tray_rect.is_some()
                && timing
                    .last_hidden_at
                    .is_some_and(|ts| ts.elapsed() < Duration::from_millis(280));
            timing.last_hidden_at = None;
            if skip_reopen {
                return;
            }
        }
    }

    show(app, tray_rect);
}

#[tauri::command]
pub fn set_popover_height(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, PopoverState>,
    height: u32,
) {
    let app = window.app_handle();
    if window.label() != LABEL || !is_visible(app) {
        return;
    }
    // A shortcut or tray click may have opened the popover on a secondary display.
    let anchor = state.0.lock().ok().and_then(|session| session.tray_rect);
    position_popover(app, &window, anchor, f64::from(height));
}

#[tauri::command]
pub fn hide_popover(app: AppHandle) {
    hide(&app, false);
}

#[tauri::command]
pub fn open_settings_window(app: AppHandle, tab: Option<String>) -> Result<(), String> {
    hide(&app, false);
    crate::panel::show(&app);
    app.emit_to(crate::panel::LABEL, "tokpulse://open-settings", tab)
        .map_err(|e| e.to_string())
}
