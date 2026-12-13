//! The main window coalesces resume with pending usage and version checks.

use tauri::AppHandle;
#[cfg(any(target_os = "macos", windows))]
use tauri::Emitter;

#[cfg(any(target_os = "macos", windows))]
fn notify(app: &AppHandle) {
    let _ = app.emit_to(crate::panel::LABEL, "tokpulse://update-action", "wake");
    let _ = app.emit_to(crate::panel::LABEL, "tokpulse://refresh", "wake");
}

#[cfg(target_os = "macos")]
pub fn register(app: &AppHandle) {
    use tauri_nspanel::objc2_app_kit::NSWorkspace;

    let app = app.clone();
    let center = NSWorkspace::sharedWorkspace().notificationCenter();
    observe_wake(&center, move || notify(&app));
}

#[cfg(target_os = "macos")]
fn observe_wake(
    center: &tauri_nspanel::objc2_foundation::NSNotificationCenter,
    wake: impl Fn() + Send + Sync + 'static,
) {
    use block2::RcBlock;
    use std::ptr::NonNull;
    use tauri_nspanel::objc2_app_kit::NSWorkspaceDidWakeNotification;
    use tauri_nspanel::objc2_foundation::NSNotification;

    let callback = RcBlock::new(move |_: NonNull<NSNotification>| wake());
    // SAFETY: The center retains its observer and copies the block. The captured
    // callback is thread-safe and outlives the app's workspace registration.
    unsafe {
        let _observer = center.addObserverForName_object_queue_usingBlock(
            Some(NSWorkspaceDidWakeNotification),
            None,
            None,
            &callback,
        );
    }
}

#[cfg(all(test, target_os = "macos"))]
#[test]
fn wake_callback_survives_registration_and_ignores_other_notifications() {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use tauri_nspanel::objc2_app_kit::{
        NSWorkspaceDidWakeNotification, NSWorkspaceWillSleepNotification,
    };
    use tauri_nspanel::objc2_foundation::NSNotificationCenter;

    let center = NSNotificationCenter::new();
    let count = Arc::new(AtomicUsize::new(0));
    let recorded = count.clone();
    observe_wake(&center, move || {
        recorded.fetch_add(1, Ordering::Relaxed);
    });
    // SAFETY: Only this test's observer receives these object-free events.
    unsafe {
        center.postNotificationName_object(NSWorkspaceWillSleepNotification, None);
        assert_eq!(count.load(Ordering::Relaxed), 0);
        center.postNotificationName_object(NSWorkspaceDidWakeNotification, None);
    }
    assert_eq!(count.load(Ordering::Relaxed), 1);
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
