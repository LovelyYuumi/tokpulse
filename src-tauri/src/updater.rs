//! CORS-free GitHub Releases / latest.json fallback updater & cross-window update state sharing.

use std::sync::Mutex;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Emitter, WebviewWindow};

const REPO: &str = "LovelyYuumi/tokpulse";
const LATEST_MANIFEST_URL: &str =
    "https://github.com/LovelyYuumi/tokpulse/releases/latest/download/latest.json";
const RELEASES_API_URL: &str =
    "https://api.github.com/repos/LovelyYuumi/tokpulse/releases/latest";
const RELEASES_PAGE_URL: &str = "https://github.com/LovelyYuumi/tokpulse/releases";

#[derive(Clone, Debug, Serialize)]
pub struct ReleaseFallbackInfo {
    pub version: String,
    pub notes: String,
    pub pub_date: Option<String>,
    pub download_url: Option<String>,
    pub release_url: String,
    pub platform_in_manifest: bool,
}

#[derive(Clone, Default, Debug, Serialize, Deserialize)]
pub struct SharedUpdateState {
    pub status: String,
    pub current_version: String,
    pub available_version: Option<String>,
    pub notes: String,
    pub mode: Option<String>,
    pub progress: Option<u32>,
}

pub struct UpdateStateStore(Mutex<SharedUpdateState>);

impl Default for UpdateStateStore {
    fn default() -> Self {
        Self(Mutex::new(SharedUpdateState {
            status: "idle".into(),
            current_version: env!("CARGO_PKG_VERSION").into(),
            ..Default::default()
        }))
    }
}

#[derive(Deserialize)]
struct ManifestPlatform {
    url: Option<String>,
}

#[derive(Deserialize)]
struct LatestManifest {
    version: Option<String>,
    notes: Option<String>,
    pub_date: Option<String>,
    platforms: Option<std::collections::HashMap<String, ManifestPlatform>>,
}

#[derive(Clone, Deserialize)]
struct ReleaseAsset {
    name: String,
    browser_download_url: String,
}

fn current_platform_key(os: &str, arch: &str) -> String {
    let mapped_os = match os {
        "macos" => "darwin",
        other => other,
    };
    format!("{mapped_os}-{arch}")
}

fn select_asset_url(assets: &[ReleaseAsset], os: &str, arch: &str) -> Option<String> {
    if os.eq_ignore_ascii_case("windows") {
        return assets
            .iter()
            .find(|a| a.name.to_ascii_lowercase().ends_with(".exe"))
            .map(|a| a.browser_download_url.clone());
    }
    if os.eq_ignore_ascii_case("macos") || os.eq_ignore_ascii_case("darwin") {
        let dmgs: Vec<&ReleaseAsset> = assets
            .iter()
            .filter(|a| a.name.to_ascii_lowercase().ends_with(".dmg"))
            .collect();
        if dmgs.is_empty() {
            return None;
        }
        let want_arm = arch.contains("aarch64") || arch.contains("arm64");
        let matched = dmgs.iter().copied().find(|a| {
            let lower = a.name.to_ascii_lowercase();
            if want_arm {
                lower.contains("aarch64") || lower.contains("arm64")
            } else {
                lower.contains("x64") || lower.contains("x86_64")
            }
        });
        return Some(
            matched
                .unwrap_or(dmgs[0])
                .browser_download_url
                .clone(),
        );
    }
    None
}

fn normalize_semver(raw: &str) -> Vec<u64> {
    let cleaned = raw
        .trim()
        .trim_start_matches(['v', 'V'])
        .split(['-', '+'])
        .next()
        .unwrap_or("");
    if cleaned.is_empty() {
        return vec![0, 0, 0];
    }
    let mut parts: Vec<u64> = cleaned
        .split('.')
        .map(|s| s.parse::<u64>().unwrap_or(0))
        .collect();
    while parts.len() < 3 {
        parts.push(0);
    }
    parts
}

fn is_newer(candidate: &str, current: &str) -> bool {
    let pa = normalize_semver(candidate);
    let pb = normalize_semver(current);
    let len = pa.len().max(pb.len());
    for i in 0..len {
        let a = pa.get(i).copied().unwrap_or(0);
        let b = pb.get(i).copied().unwrap_or(0);
        if a != b {
            return a > b;
        }
    }
    !candidate.contains('-') && current.contains('-')
}

fn build_client(version: &str) -> Result<reqwest::Client, String> {
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    reqwest::Client::builder()
        .user_agent(format!("TokPulse/{version} ({REPO})"))
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())
}

async fn fetch_release_assets_quietly(
    client: &reqwest::Client,
    os: &str,
    arch: &str,
) -> Option<String> {
    let resp = client
        .get(RELEASES_API_URL)
        .header("Accept", "application/vnd.github+json")
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let body: Value = resp.json().await.ok()?;
    let assets: Vec<ReleaseAsset> =
        serde_json::from_value(body.get("assets")?.clone()).ok()?;
    select_asset_url(&assets, os, arch)
}

#[tauri::command]
pub async fn check_release_fallback(app: AppHandle) -> Result<ReleaseFallbackInfo, String> {
    let current_version = app.package_info().version.to_string();
    let client = build_client(&current_version)?;
    let os = std::env::consts::OS;
    let arch = std::env::consts::ARCH;
    let platform_key = current_platform_key(os, arch);

    // Primary fallback: static latest.json fetched in Rust (no CORS, no GitHub API quota).
    if let Ok(resp) = client.get(LATEST_MANIFEST_URL).send().await {
        if resp.status().is_success() {
            if let Ok(manifest) = resp.json::<LatestManifest>().await {
                if let Some(raw_ver) = manifest.version.as_deref() {
                    let version = raw_ver.trim().trim_start_matches(['v', 'V']).to_string();
                    if !version.is_empty() {
                        let platform_entry = manifest
                            .platforms
                            .as_ref()
                            .and_then(|p| p.get(&platform_key));
                        let platform_in_manifest = platform_entry.is_some();
                        let mut download_url = if os == "windows" {
                            platform_entry.and_then(|p| p.url.clone())
                        } else {
                            None
                        };
                        if os == "macos" && is_newer(&version, &current_version) {
                            download_url = fetch_release_assets_quietly(&client, os, arch)
                                .await
                                .or_else(|| platform_entry.and_then(|p| p.url.clone()));
                        }
                        return Ok(ReleaseFallbackInfo {
                            release_url: format!("{RELEASES_PAGE_URL}/tag/v{version}"),
                            version,
                            notes: manifest.notes.unwrap_or_default(),
                            pub_date: manifest.pub_date,
                            download_url,
                            platform_in_manifest,
                        });
                    }
                }
            }
        }
    }

    // Secondary fallback: GitHub Releases API (60 req/hr unauthenticated quota).
    let resp = client
        .get(RELEASES_API_URL)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if resp.status().as_u16() == 404 {
        return Ok(ReleaseFallbackInfo {
            version: current_version,
            notes: String::new(),
            pub_date: None,
            download_url: None,
            release_url: RELEASES_PAGE_URL.to_string(),
            platform_in_manifest: false,
        });
    }
    if resp.status().as_u16() == 403 {
        return Err("HTTP 403 (GitHub API rate limit)".to_string());
    }
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    let body: Value = resp.json().await.map_err(|e| e.to_string())?;
    let tag = body
        .get("tag_name")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();
    let version = if tag.is_empty() {
        current_version
    } else {
        tag
    };
    let assets: Vec<ReleaseAsset> = body
        .get("assets")
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .unwrap_or_default();
    let download_url = select_asset_url(&assets, os, arch);

    Ok(ReleaseFallbackInfo {
        version,
        notes: body
            .get("body")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string(),
        pub_date: body
            .get("published_at")
            .and_then(Value::as_str)
            .map(ToString::to_string),
        download_url,
        release_url: body
            .get("html_url")
            .and_then(Value::as_str)
            .unwrap_or(RELEASES_PAGE_URL)
            .to_string(),
        platform_in_manifest: false,
    })
}

#[tauri::command]
pub fn get_update_state(store: tauri::State<'_, UpdateStateStore>) -> SharedUpdateState {
    store.0.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

#[tauri::command]
pub fn publish_update_state(
    app: AppHandle,
    window: WebviewWindow,
    store: tauri::State<'_, UpdateStateStore>,
    state: SharedUpdateState,
) -> Result<(), String> {
    if window.label() != crate::panel::LABEL {
        return Err("Only the main window can publish update state".into());
    }
    if let Ok(mut guard) = store.0.lock() {
        *guard = state.clone();
    }
    let _ = app.emit_to(crate::popover::LABEL, "tokpulse://update-state", state.clone());
    let _ = app.emit_to(crate::hud::HUD_LABEL, "tokpulse://update-state", state);
    Ok(())
}

#[tauri::command]
pub fn request_update_action(app: AppHandle, action: String) -> Result<(), String> {
    app.emit_to(crate::panel::LABEL, "tokpulse://update-action", action)
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_manifest_and_selects_platform_assets() {
        let json = r#"{
          "version": "0.2.0",
          "notes": "Release 0.2.0",
          "pub_date": "2026-11-30T00:00:00Z",
          "platforms": {
            "windows-x86_64": { "url": "https://example.com/TokPulse_0.2.0_x64-setup.exe" },
            "darwin-aarch64": { "url": "https://example.com/TokPulse_arm64.app.tar.gz" }
          }
        }"#;
        let parsed: LatestManifest = serde_json::from_str(json).expect("parse manifest");
        assert_eq!(parsed.version.as_deref(), Some("0.2.0"));
        assert!(is_newer("0.2.0", "0.1.0"));
        assert!(!is_newer("0.2.0", "0.2.0"));

        let key = current_platform_key("macos", "aarch64");
        assert_eq!(key, "darwin-aarch64");
        assert!(parsed.platforms.as_ref().unwrap().contains_key(&key));

        let assets = vec![
            ReleaseAsset {
                name: "TokPulse_0.2.0_x64-setup.exe".into(),
                browser_download_url: "https://example.com/win.exe".into(),
            },
            ReleaseAsset {
                name: "TokPulse_0.2.0_aarch64.dmg".into(),
                browser_download_url: "https://example.com/mac-arm.dmg".into(),
            },
            ReleaseAsset {
                name: "TokPulse_0.2.0_x64.dmg".into(),
                browser_download_url: "https://example.com/mac-x64.dmg".into(),
            },
        ];
        assert_eq!(
            select_asset_url(&assets, "windows", "x86_64").as_deref(),
            Some("https://example.com/win.exe")
        );
        assert_eq!(
            select_asset_url(&assets, "macos", "aarch64").as_deref(),
            Some("https://example.com/mac-arm.dmg")
        );
        assert_eq!(
            select_asset_url(&assets, "macos", "x86_64").as_deref(),
            Some("https://example.com/mac-x64.dmg")
        );
    }
}
