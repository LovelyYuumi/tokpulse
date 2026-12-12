//! Forward system resume to the one window that owns the update deadline.
//! The popover and HUD never check for updates themselves.

use tauri::AppHandle;
#[cfg(any(target_os = "macos", windows))]
use tauri::Emitter;

#[cfg(any(target_os = "macos", windows))]
fn notify(app: &AppHandle) {
    let _ = app.emit_to(crate::panel::LABEL, "tokpulse://update-action", "wake");
}

#[cfg(target_os = "macos")]
pub fn register(app: &AppHandle) {
    use block2::RcBlock;
    use std::ptr::NonNull;
    use tauri_nspanel::objc2_app_kit::{NSWorkspace, NSWorkspaceDidWakeNotification};
    use tauri_nspanel::objc2_foundation::NSNotification;

    let app = app.clone();
    let callback = RcBlock::new(move |_: NonNull<NSNotification>| notify(&app));
    let center = NSWorkspace::sharedWorkspace().notificationCenter();
    // SAFETY: The workspace center copies the block for the lifetime of this
    // process. It captures only the thread-safe app handle, no borrowed objects.
    unsafe {
        let _observer = center.addObserverForName_object_queue_usingBlock(
            Some(NSWorkspaceDidWakeNotification),
            None,
            None,
            &callback,
        );
    }
}

#[cfg(windows)]
pub fn register(app: &AppHandle) {
    use std::ffi::c_void;
    use std::ptr::null_mut;
    use std::sync::OnceLock;
    use windows_sys::Win32::System::Power::{
        PowerRegisterSuspendResumeNotification, DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        DEVICE_NOTIFY_CALLBACK, PBT_APMRESUMEAUTOMATIC,
    };

    // The OS registration is process-wide. Keep the callback independent of
    // any HWND and never pass a borrowed Rust pointer through its context.
    static APP: OnceLock<AppHandle> = OnceLock::new();
    unsafe extern "system" fn callback(_: *const c_void, event: u32, _: *const c_void) -> u32 {
        if event == PBT_APMRESUMEAUTOMATIC {
            if let Some(app) = APP.get() {
                notify(app);
            }
        }
        0
    }

    if APP.set(app.clone()).is_err() {
        return;
    }
    let mut params = DEVICE_NOTIFY_SUBSCRIBE_PARAMETERS {
        Callback: Some(callback),
        Context: null_mut(),
    };
    let mut registration = null_mut();
    // SAFETY: Windows copies the callback descriptor during registration.
    let result = unsafe {
        PowerRegisterSuspendResumeNotification(
            DEVICE_NOTIFY_CALLBACK,
            std::ptr::addr_of_mut!(params).cast(),
            &mut registration,
        )
    };
    if result != 0 {
        eprintln!("TokPulse: update wake registration failed ({result})");
    }
}

#[cfg(not(any(target_os = "macos", windows)))]
pub fn register(_: &AppHandle) {}
