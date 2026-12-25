//! Safe export of Annual Report PNG posters to the user's Downloads folder.
//! Never accepts a filename or path from the webview; validates PNG framing and decoding.

use std::fs::{self, OpenOptions};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};

const MAX_POSTER_BYTES: usize = 12 * 1024 * 1024;
const PNG_MAGIC: &[u8] = b"\x89PNG\r\n\x1a\n";
const PNG_IEND: &[u8] = b"\0\0\0\0IEND\xaeB\x60\x82";

fn validate_poster_png(year: u16, bytes: &[u8]) -> Result<(), String> {
    if !(2000..=9999).contains(&year) {
        return Err("Invalid poster year".into());
    }
    if bytes.len() < 33 || bytes.len() > MAX_POSTER_BYTES {
        return Err("Invalid poster PNG size".into());
    }
    if !bytes.starts_with(PNG_MAGIC) || !bytes.ends_with(PNG_IEND) {
        return Err("Invalid PNG framing".into());
    }
    tauri::image::Image::from_bytes(bytes).map_err(|err| format!("Invalid PNG image: {err}"))?;
    Ok(())
}

fn write_unique_poster(dir: &Path, year: u16, bytes: &[u8]) -> io::Result<String> {
    fs::create_dir_all(dir)?;
    for n in 1..=1000 {
        let filename = if n == 1 {
            format!("TokPulse-Annual-{year}.png")
        } else {
            format!("TokPulse-Annual-{year} ({n}).png")
        };
        let path: PathBuf = dir.join(&filename);
        match OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut file) => {
                if let Err(err) = file.write_all(bytes).and_then(|_| file.sync_all()) {
                    drop(file);
                    let _ = fs::remove_file(&path);
                    return Err(err);
                }
                return Ok(filename);
            }
            Err(err) if err.kind() == ErrorKind::AlreadyExists => continue,
            Err(err) => return Err(err),
        }
    }
    Err(io::Error::new(
        ErrorKind::AlreadyExists,
        "Too many exported posters for this year",
    ))
}

#[tauri::command]
pub fn save_annual_poster(
    window: tauri::WebviewWindow,
    year: u16,
    png_bytes: Vec<u8>,
) -> Result<String, String> {
    if window.label() != crate::panel::LABEL {
        return Err("Only the main window can export annual posters".into());
    }
    validate_poster_png(year, &png_bytes)?;
    let downloads = dirs::download_dir()
        .or_else(|| dirs::home_dir().map(|h| h.join("Downloads")))
        .ok_or_else(|| "Unable to locate Downloads directory".to_string())?;
    write_unique_poster(&downloads, year, &png_bytes).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    const VALID_1X1_PNG: [u8; 68] = [
        137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1,
        8, 6, 0, 0, 0, 31, 21, 196, 137, 0, 0, 0, 11, 73, 68, 65, 84, 120, 156, 99, 96, 0, 2,
        0, 0, 5, 0, 1, 122, 94, 171, 63, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
    ];

    #[test]
    fn validates_poster_year_and_png_payload() {
        assert!(validate_poster_png(2026, &VALID_1X1_PNG).is_ok());
        assert!(validate_poster_png(1999, &VALID_1X1_PNG).is_err());
        assert!(validate_poster_png(2026, b"not a png").is_err());
        assert!(validate_poster_png(2026, &VALID_1X1_PNG[..20]).is_err());
    }

    #[test]
    fn writes_unique_filenames_without_overwriting() {
        let dir = std::env::temp_dir().join(format!(
            "tokpulse-annual-export-test-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        let first = write_unique_poster(&dir, 2026, &VALID_1X1_PNG).expect("first write");
        let second = write_unique_poster(&dir, 2026, &VALID_1X1_PNG).expect("second write");
        assert_eq!(first, "TokPulse-Annual-2026.png");
        assert_eq!(second, "TokPulse-Annual-2026 (2).png");
        assert_eq!(fs::read(dir.join(&first)).unwrap(), VALID_1X1_PNG);
        assert_eq!(fs::read(dir.join(&second)).unwrap(), VALID_1X1_PNG);
        let _ = fs::remove_dir_all(&dir);
    }
}
