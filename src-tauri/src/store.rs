//! Persistent local state (~/.tokei shared with collector + ~/.tokpulse UI/HUD prefs)
//! and OS credential storage (Windows Credential Manager / macOS Keychain / Linux Secret Service).

use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;

use serde_json::{Map, Value};

const KEYRING_SERVICE: &str = "com.tokpulse.app.provider-api-key";
static CONFIG_LOCK: Mutex<()> = Mutex::new(());

pub(crate) const SECRETS: &[(&str, &str)] = &[
    ("sub2api", "SUB2API_API_KEY"),
    ("zai", "Z_AI_API_KEY"),
    ("minimax", "TOKEI_MINIMAX_API_KEY"),
];

pub fn tokei_dir() -> Result<PathBuf, String> {
    #[cfg(debug_assertions)]
    if let Some(dir) = std::env::var_os("TOKPULSE_TEST_STATE_DIR").or_else(|| std::env::var_os("TOKEI_TEST_STATE_DIR")) {
        let dir = PathBuf::from(dir);
        if dir.is_absolute() {
            return Ok(dir);
        }
        return Err("Test state dir must be an absolute path".into());
    }
    let home = dirs::home_dir().ok_or_else(|| "Unable to locate home directory".to_string())?;
    Ok(home.join(".tokei"))
}

pub fn tokpulse_dir() -> Result<PathBuf, String> {
    #[cfg(debug_assertions)]
    if let Some(dir) = std::env::var_os("TOKPULSE_TEST_STATE_DIR") {
        let dir = PathBuf::from(dir);
        if dir.is_absolute() {
            return Ok(dir);
        }
        return Err("TOKPULSE_TEST_STATE_DIR must be an absolute path".into());
    }
    let home = dirs::home_dir().ok_or_else(|| "Unable to locate home directory".to_string())?;
    Ok(home.join(".tokpulse"))
}

fn checked_name(name: &str) -> Result<&str, String> {
    let ok = !name.is_empty()
        && name.len() <= 80
        && !name.starts_with('.')
        && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
    if ok {
        Ok(name)
    } else {
        Err(format!("Disallowed filename: {name}"))
    }
}

pub fn atomic_write(path: &PathBuf, content: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or_else(|| "Path has no parent".to_string())?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let tmp = dir.join(format!(
        ".{}.tmp-{}",
        path.file_name().and_then(|n| n.to_str()).unwrap_or("file"),
        std::process::id()
    ));
    {
        let mut file = fs::File::create(&tmp).map_err(|e| e.to_string())?;
        file.write_all(content).map_err(|e| e.to_string())?;
        file.sync_all().ok();
    }
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })
}

#[tauri::command]
pub fn read_tokei_file(name: String) -> Result<Option<String>, String> {
    let path = tokei_dir()?.join(checked_name(&name)?);
    match fs::read(&path) {
        Ok(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).into_owned())),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
pub fn write_tokei_file(name: String, content: String) -> Result<(), String> {
    let path = tokei_dir()?.join(checked_name(&name)?);
    atomic_write(&path, content.as_bytes())
}

#[tauri::command]
pub fn read_tokpulse_file(name: String) -> Result<Option<String>, String> {
    let path = tokpulse_dir()?.join(checked_name(&name)?);
    match fs::read(&path) {
        Ok(bytes) => Ok(Some(String::from_utf8_lossy(&bytes).into_owned())),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
pub fn write_tokpulse_file(name: String, content: String) -> Result<(), String> {
    let path = tokpulse_dir()?.join(checked_name(&name)?);
    atomic_write(&path, content.as_bytes())
}

fn read_config() -> Result<Map<String, Value>, String> {
    match fs::read(tokei_dir()?.join("config.json")) {
        Ok(bytes) => match serde_json::from_slice::<Value>(&bytes) {
            Ok(Value::Object(map)) => Ok(map),
            _ => Err("config.json is not a valid JSON object".to_string()),
        },
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(Map::new()),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
pub fn read_tokei_config() -> Value {
    Value::Object(read_config().unwrap_or_default())
}

#[tauri::command]
pub fn update_tokei_config(patch: Map<String, Value>) -> Result<Value, String> {
    let _guard = CONFIG_LOCK.lock().unwrap_or_else(|p| p.into_inner());
    let mut config = read_config()?;
    for (key, value) in patch {
        if value.is_null() {
            config.remove(&key);
        } else {
            config.insert(key, value);
        }
    }
    let text = serde_json::to_string_pretty(&Value::Object(config.clone())).map_err(|e| e.to_string())?;
    atomic_write(&tokei_dir()?.join("config.json"), text.as_bytes())?;
    Ok(Value::Object(config))
}

fn check_provider(provider: &str) -> Result<(), String> {
    if !SECRETS.iter().any(|(name, _)| *name == provider) {
        return Err(format!("Unknown provider: {provider}"));
    }
    Ok(())
}

fn secret_entry(provider: &str) -> Result<keyring::Entry, String> {
    check_provider(provider)?;
    keyring::Entry::new(KEYRING_SERVICE, provider).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn has_secret(provider: String) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        match secret_entry(&provider)?.get_password() {
            Ok(value) => Ok(!value.is_empty()),
            Err(keyring::Error::NoEntry) => Ok(false),
            Err(err) => Err(err.to_string()),
        }
    })
    .await
    .map_err(|err| err.to_string())?
}

#[tauri::command]
pub fn set_secret(provider: String, value: String) -> Result<(), String> {
    let value = value.trim();
    if value.is_empty() {
        return delete_secret(provider);
    }
    secret_entry(&provider)?.set_password(value).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_secret(provider: String) -> Result<(), String> {
    match secret_entry(&provider)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(err) => Err(err.to_string()),
    }
}

pub fn collector_credentials(args: &[String]) -> Vec<(String, String)> {
    if args.iter().any(|arg| arg == "--local-only") || args == ["--antigravity-only"] {
        return Vec::new();
    }
    SECRETS
        .iter()
        .filter_map(|(provider, env)| {
            let value = keyring::Entry::new(KEYRING_SERVICE, provider).ok()?.get_password().ok()?;
            (!value.is_empty()).then(|| (env.to_string(), value))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_invalid_filenames() {
        assert!(checked_name("hud.json").is_ok());
        assert!(checked_name("../etc/passwd").is_err());
        assert!(checked_name(".hidden").is_err());
        assert!(checked_name("").is_err());
    }
}
