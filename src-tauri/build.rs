fn main() {
    #[cfg(target_os = "macos")]
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/gemini_window.m");
        println!("cargo:rustc-link-lib=framework=ApplicationServices");
        cc::Build::new()
            .file("src/gemini_window.m")
            .flag("-fobjc-arc")
            .compile("gemini_window");
    }
    tauri_build::build()
}
