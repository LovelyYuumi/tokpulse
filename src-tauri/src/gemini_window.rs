#[cfg(target_os = "macos")]
fn read_window() -> Result<serde_json::Value, String> {
    extern "C" {
        fn tokpulse_gemini_window(output: *mut u8, capacity: usize) -> i32;
    }
    let mut buffer = [0u8; 8192];
    // SAFETY: The native function copies at most capacity bytes and retains no pointer.
    let length = unsafe { tokpulse_gemini_window(buffer.as_mut_ptr(), buffer.len()) };
    serde_json::from_slice(&buffer[..length as usize]).map_err(|_| "No Gemini reading".into())
}

#[tauri::command]
pub async fn read_gemini_app_window(
    window: tauri::WebviewWindow,
) -> Result<serde_json::Value, String> {
    if window.label() != crate::panel::LABEL {
        return Err("Only the main panel can read Gemini status".into());
    }
    #[cfg(target_os = "macos")]
    {
        tauri::async_runtime::spawn_blocking(read_window)
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "macos"))]
    Err("Gemini window readings require macOS".into())
}
