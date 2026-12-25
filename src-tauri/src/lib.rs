mod annual_export;
mod daemon;
mod gemini_window;
mod grok_auth;
mod hud;
mod onboarding;
mod panel;
mod placement;
mod popover;
mod power;
mod snapshot;
mod store;
mod update_wake;
mod updater;
mod watcher;

use std::sync::Mutex;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, WindowEvent, Wry};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

#[tauri::command]
async fn run_collector(
    app: AppHandle,
    window: tauri::WebviewWindow,
    daemon_state: tauri::State<'_, daemon::DaemonState>,
    args: Vec<String>,
) -> Result<String, String> {
    if window.label() != panel::LABEL {
        return Err("Usage collection belongs to the main window".into());
    }
    let state = daemon_state.inner();
    let credentials = store::collector_credentials(&args);
    // Use spawn_blocking with cloned AppHandle; keep DaemonState sync via app.state.
    let _ = state;
    tauri::async_runtime::spawn_blocking(move || {
        let d = app.state::<daemon::DaemonState>();
        daemon::run(&app, d.inner(), &args, &credentials)
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
async fn run_collector_raw(
    app: AppHandle,
    window: tauri::WebviewWindow,
    args: Vec<String>,
) -> Result<daemon::RawOutput, String> {
    if window.label() != panel::LABEL {
        return Err("Diagnostics belong to the main window".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        daemon::run_raw(
            &app,
            &args,
            &store::collector_credentials(&args),
            std::time::Duration::from_secs(8),
        )
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
fn get_engine_diagnostics(
    app: AppHandle,
    daemon_state: tauri::State<'_, daemon::DaemonState>,
    watcher_state: tauri::State<'_, watcher::FsWatcherState>,
) -> serde_json::Value {
    serde_json::json!({
        "daemon": daemon_state.stats(),
        "watcher": watcher_state.status(),
        "hud": hud::diagnostics(&app),
    })
}

#[tauri::command]
fn set_tray_tooltip(app: AppHandle, text: String) {
    if let Some(tray) = app.tray_by_id("main") {
        let _ = tray.set_tooltip(Some(text));
    }
}

// 菜单栏文字仅 macOS 支持；Windows 托盘没有等价的常驻文本区域。
#[tauri::command]
fn set_tray_title(app: AppHandle, text: String) {
    #[cfg(target_os = "macos")]
    if let Some(tray) = app.tray_by_id("main") {
        let title = (!text.is_empty()).then_some(text);
        let _ = tray.set_title(title.as_deref());
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, text);
}

#[tauri::command]
fn set_tray_icon(
    app: AppHandle,
    window: tauri::WebviewWindow,
    png_bytes: Vec<u8>,
    is_template: bool,
) -> Result<(), String> {
    if window.label() != panel::LABEL {
        return Err("Tray icon belongs to the main window".into());
    }
    let Some(tray) = app.tray_by_id("main") else {
        return Ok(());
    };
    let image = tauri::image::Image::from_bytes(&png_bytes).map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    {
        if is_template {
            tray.set_icon_templated(Some(image))
                .map_err(|e| e.to_string())?;
        } else {
            tray.set_icon(Some(image)).map_err(|e| e.to_string())?;
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = is_template;
        tray.set_icon(Some(image)).map_err(|e| e.to_string())?;
    }
    Ok(())
}

struct TrayMenu {
    open: MenuItem<Wry>,
    hud_toggle: MenuItem<Wry>,
    refresh: MenuItem<Wry>,
    settings: MenuItem<Wry>,
    check_update: MenuItem<Wry>,
    autostart: CheckMenuItem<Wry>,
    quit: MenuItem<Wry>,
}

#[tauri::command]
fn set_tray_menu_labels(
    app: AppHandle,
    menu: tauri::State<'_, TrayMenu>,
    open: String,
    hud: String,
    refresh: String,
    settings: String,
    check_update: Option<String>,
    autostart: String,
    quit: String,
) {
    let _ = menu.open.set_text(open);
    let _ = menu.hud_toggle.set_text(hud);
    let _ = menu.refresh.set_text(refresh);
    let _ = menu.settings.set_text(settings);
    if let Some(label) = check_update {
        let _ = menu.check_update.set_text(label);
    }
    let _ = menu.autostart.set_text(autostart);
    let _ = menu
        .autostart
        .set_checked(app.autolaunch().is_enabled().unwrap_or(false));
    let _ = menu.quit.set_text(quit);
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.state::<watcher::FsWatcherState>().stop();
    app.state::<daemon::DaemonState>().shutdown();
    app.exit(0);
}

#[tauri::command]
fn set_keep_awake(state: tauri::State<'_, Mutex<power::KeepAwake>>, on: bool) -> bool {
    state.lock().map(|mut keep| keep.set(on)).unwrap_or(false)
}

#[tauri::command]
fn keep_awake_active(state: tauri::State<'_, Mutex<power::KeepAwake>>) -> bool {
    state.lock().map(|keep| keep.active()).unwrap_or(false)
}

#[tauri::command]
fn get_platform_info() -> (String, String) {
    (
        std::env::consts::OS.to_string(),
        std::env::consts::ARCH.to_string(),
    )
}

#[tauri::command]
fn send_os_notification(
    app: AppHandle,
    window: tauri::WebviewWindow,
    title: String,
    body: String,
) -> Result<(), String> {
    if window.label() != panel::LABEL {
        return Err("Notifications belong to the main window".into());
    }
    use tauri_plugin_notification::NotificationExt;
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn copy_png_to_clipboard(app: AppHandle, png_bytes: Vec<u8>) -> Result<(), String> {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    let image = tauri::image::Image::from_bytes(&png_bytes).map_err(|e| e.to_string())?;
    app.clipboard()
        .write_image(&image)
        .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            let show_popover =
                cfg!(debug_assertions) && args.iter().any(|arg| arg == "--show-popover");
            // The macOS instance listener runs off-thread; NSPanel ordering must run on the UI thread.
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || {
                if show_popover {
                    popover::show(&handle, None);
                } else {
                    panel::show(&handle);
                }
            });
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .on_menu_event(|app, event| match event.id().as_ref() {
            "hud_ctx_mode" => {
                let _ = app.emit_to(hud::HUD_LABEL, "tokpulse://hud-action", "toggle-mode");
            }
            "hud_ctx_lock" => {
                let state = app.state::<hud::HudState>();
                let locked = state.0.lock().map(|g| g.locked).unwrap_or(false);
                let _ = hud::hud_update_prefs(app.clone(), state, None, None, Some(!locked));
            }
            "hud_ctx_expand" => {
                let _ = app.emit_to(hud::HUD_LABEL, "tokpulse://hud-action", "toggle-expand");
            }
            "hud_ctx_popover" => popover::toggle(app, None),
            "hud_ctx_panel" => panel::show(app),
            "hud_ctx_hide" => {
                let state = app.state::<hud::HudState>();
                let _ = hud::hud_set_visible(app.clone(), state, false);
            }
            _ => {}
        })
        .manage(Mutex::new(power::KeepAwake::default()))
        .manage(daemon::DaemonState::default())
        .manage(watcher::FsWatcherState::default())
        // Must run BEFORE HudState::load() so legacy ~/.tokpulse/hud.json is detected reliably.
        .manage(onboarding::OnboardingState::load())
        .manage(hud::HudState::load())
        .manage(popover::PopoverState::default())
        .manage(snapshot::SnapshotStore::default())
        .manage(updater::UpdateStateStore::default())
        .invoke_handler(tauri::generate_handler![
            run_collector,
            run_collector_raw,
            gemini_window::read_gemini_app_window,
            get_engine_diagnostics,
            set_tray_tooltip,
            set_tray_title,
            set_tray_icon,
            set_tray_menu_labels,
            quit_app,
            set_keep_awake,
            keep_awake_active,
            get_platform_info,
            send_os_notification,
            copy_png_to_clipboard,
            annual_export::save_annual_poster,
            onboarding::get_onboarding_status,
            onboarding::complete_onboarding,
            grok_auth::grok_bot_authorization_status,
            grok_auth::authorize_grok_bot,
            panel::open_main_window,
            panel::hide_main_window,
            panel::set_global_shortcuts,
            popover::hide_popover,
            popover::set_popover_height,
            popover::open_settings_window,
            hud::hud_get_state,
            hud::hud_set_visible,
            hud::hud_toggle,
            hud::hud_set_size,
            hud::hud_snap_to_edge,
            hud::hud_undock,
            hud::hud_update_prefs,
            hud::hud_show_context_menu,
            hud::hud_is_cursor_inside,
            snapshot::get_usage_snapshot,
            snapshot::publish_usage_snapshot,
            snapshot::request_usage_refresh,
            updater::check_release_fallback,
            updater::get_update_state,
            updater::publish_update_state,
            updater::request_update_action,
            store::read_tokei_file,
            store::write_tokei_file,
            store::read_tokpulse_file,
            store::write_tokpulse_file,
            store::read_tokei_config,
            store::update_tokei_config,
            store::has_secret,
            store::set_secret,
            store::delete_secret,
        ])
        .setup(|app| {
            // 纯菜单栏应用：无 Dock 图标，界面通过菜单栏/托盘与 HUD 胶囊触达。
            #[cfg(target_os = "macos")]
            app.set_activation_policy(tauri::ActivationPolicy::Accessory);
            #[cfg(target_os = "macos")]
            app.handle().plugin(tauri_nspanel::init())?;
            build_tray(app.handle())?;
            hud::init_window(app.handle());
            popover::init_window(app.handle());
            panel::register_shortcuts(app.handle());
            update_wake::register(app.handle());

            let watcher_handle = app.handle().clone();
            std::thread::spawn(move || {
                let state = watcher_handle.state::<watcher::FsWatcherState>();
                watcher::start(&watcher_handle, state.inner());
            });

            if let Some(window) = app.get_webview_window(panel::LABEL) {
                let handle = app.handle().clone();
                window.on_window_event(move |event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        panel::hide(&handle);
                    }
                });
            }

            if app.state::<onboarding::OnboardingState>().should_show() {
                panel::show(app.handle());
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running TokPulse");
}

fn build_tray(app: &AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "打开主面板", true, None::<&str>)?;
    let hud_toggle = MenuItem::with_id(app, "hud", "显示/隐藏悬浮胶囊", true, None::<&str>)?;
    let refresh = MenuItem::with_id(app, "refresh", "立即刷新", true, None::<&str>)?;
    let settings = MenuItem::with_id(app, "settings", "设置", true, None::<&str>)?;
    let check_update = MenuItem::with_id(app, "check_update", "检查更新", true, None::<&str>)?;
    let autostart_on = app.autolaunch().is_enabled().unwrap_or(false);
    let autostart = CheckMenuItem::with_id(
        app,
        "autostart",
        "登录时启动",
        true,
        autostart_on,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(
        app,
        &[
            &open,
            &hud_toggle,
            &refresh,
            &settings,
            &check_update,
            &autostart,
            &separator,
            &quit,
        ],
    )?;
    app.manage(TrayMenu {
        open,
        hud_toggle,
        refresh: refresh.clone(),
        settings: settings.clone(),
        check_update: check_update.clone(),
        autostart: autostart.clone(),
        quit: quit.clone(),
    });

    let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/tray-default.png"))
        .unwrap_or_else(|_| app.default_window_icon().cloned().expect("bundle icon"));

    let builder = TrayIconBuilder::with_id("main")
        .tooltip("TokPulse")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .icon(icon);

    builder
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "open" => panel::show(app),
            "hud" => {
                let state = app.state::<hud::HudState>();
                let _ = hud::hud_toggle(app.clone(), state);
            }
            "refresh" => {
                let _ = app.emit_to(panel::LABEL, "tokpulse://refresh", ());
            }
            "settings" => {
                panel::show(app);
                let _ = app.emit_to(panel::LABEL, "tokpulse://open-settings", None::<String>);
            }
            "check_update" => {
                panel::show(app);
                let _ = app.emit_to(panel::LABEL, "tokpulse://open-settings", Some("system"));
                let _ = app.emit_to(panel::LABEL, "tokpulse://update-action", "check");
            }
            "autostart" => {
                let launcher = app.autolaunch();
                let enabled = launcher.is_enabled().unwrap_or(false);
                let _ = if enabled {
                    launcher.disable()
                } else {
                    launcher.enable()
                };
                let _ = autostart.set_checked(launcher.is_enabled().unwrap_or(false));
            }
            "quit" => {
                app.state::<watcher::FsWatcherState>().stop();
                app.state::<daemon::DaemonState>().shutdown();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                rect,
                ..
            } = event
            {
                popover::toggle(tray.app_handle(), Some(rect));
            }
        })
        .build(app)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn decodes_share_png_for_clipboard() {
        let png: [u8; 68] = [
            137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1,
            8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 11, 73, 68, 65, 84, 120, 156, 99, 96, 0, 2,
            0, 0, 5, 0, 1, 122, 94, 171, 63, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
        ];
        let image = tauri::image::Image::from_bytes(&png).expect("decode valid 1x1 png");
        assert_eq!(image.width(), 1);
        assert_eq!(image.height(), 1);
    }
}
