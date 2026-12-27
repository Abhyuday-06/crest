#[path = "src/gmail_desktop.rs"]
mod gmail_desktop;

fn google_client() {
    use std::{env, fs, path::PathBuf};
    println!("cargo:rerun-if-env-changed=CREST_GOOGLE_DESKTOP_JSON");
    println!("cargo:rerun-if-changed=src/gmail_desktop.rs");
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("gmail-client.json");
    let data = match env::var_os("CREST_GOOGLE_DESKTOP_JSON") {
        None => String::new(),
        Some(file) => {
            let file = PathBuf::from(file);
            assert!(file.is_absolute() && file.is_file(), "Expected an absolute Google Desktop JSON file path");
            assert!(file.metadata().unwrap().len() <= 65536, "Invalid Google desktop file");
            println!("cargo:rerun-if-changed={}", file.display());
            let raw = fs::read_to_string(file).expect("Cannot read Google desktop client");
            let client = gmail_desktop::parse_app(&raw).expect("Expected Google's Desktop app download");
            serde_json::to_string(&client).unwrap()
        }
    };
    fs::write(out, data).unwrap();
}

fn main() {
    google_client();
    // The exe icon is embedded as a resource. Without this, a new icon from `tauri icon`
    // only shows up once Cargo happens to rerun the build script.
    println!("cargo:rerun-if-changed=icons/icon.ico");
    // Media Foundation (recording) is missing on Windows N editions without the Media Feature Pack: loaded on first use instead of
    // at start, so Crest still starts there; capture::media_foundation checks for it before the first call. x64 and ARM64 alike.
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") && std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc") {
        for dll in ["mfplat.dll", "mfreadwrite.dll"] {
            println!("cargo:rustc-link-arg-bin=crest=/DELAYLOAD:{dll}");
        }
        println!("cargo:rustc-link-arg-bin=crest=delayimp.lib");
    }
    tauri_build::build()
}
