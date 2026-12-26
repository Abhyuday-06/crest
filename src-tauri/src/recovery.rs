//! Recovery runs before creating any Crest webview. A marker disarms saved
//! desktop features on the next normal start, without discarding user data.
use std::path::PathBuf;
use tauri::AppHandle;
use windows::Win32::Foundation::CloseHandle;
use windows::Win32::System::Diagnostics::ToolHelp::*;

fn marker() -> Option<PathBuf> {
    crate::taskbar::explorer::record_path().map(|p| p.with_file_name("safe-mode"))
}

pub fn requested() -> bool {
    marker().is_some_and(|p| p.is_file())
}

#[tauri::command]
pub fn recovery_complete() {
    if let Some(p) = marker() {
        let _ = std::fs::remove_file(p);
    }
}

/// A local receipt for the explicit dock setup command. Never log profile contents.
#[tauri::command]
pub fn dock_result(window: tauri::WebviewWindow, app: AppHandle, ok: bool, clock: bool, battery: bool, glass: bool) {
    if window.label() == "notch" && matches!(std::env::args().nth(1).as_deref(), Some("--frosted-dock" | "--restore-dock")) {
        if let Ok(dir) = crate::portable::local_data_dir(&app) {
            let _ = std::fs::write(dir.join("dock-result.txt"), format!("{} {} clock={clock} battery={battery} glass={glass}", std::process::id(), if ok { "saved" } else { "failed" }));
        }
    }
}

pub fn disarm() {
    if let Some(p) = marker() {
        let _ = mark(&p);
    }
}

fn mark(p: &std::path::Path) -> std::io::Result<()> {
    if let Some(dir) = p.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::write(p, b"1")
}

pub fn exit(app: &AppHandle) {
    disarm();
    crate::taskbar::bar::switch_off();
    app.exit(0);
}

pub fn cold() -> ! {
    disarm();
    crate::restore_taskbar();
    crate::restore_osd();
    crate::restore_banners();
    std::process::exit(if requested() { 0 } else { 1 })
}

// The guard uses the exact same executable. An unreadable path is ambiguous,
// so never take over Explorer while that process is alive.
pub fn other_manager() -> bool {
    let Ok(me) = std::env::current_exe().and_then(|p| p.canonicalize()) else {
        return true;
    };
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
            return true;
        };
        let mut p = PROCESSENTRY32W {
            dwSize: size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut more = Process32FirstW(snapshot, &mut p).is_ok();
        let mut conflict = !more;
        while more {
            let n = p
                .szExeFile
                .iter()
                .position(|x| *x == 0)
                .unwrap_or(p.szExeFile.len());
            if p.th32ProcessID != std::process::id()
                && String::from_utf16_lossy(&p.szExeFile[..n]).eq_ignore_ascii_case("crest.exe")
            {
                if crate::mixer::process_path(p.th32ProcessID)
                    .and_then(|path| PathBuf::from(path).canonicalize().ok())
                    .as_ref()
                    != Some(&me)
                {
                    conflict = true;
                    break;
                }
            }
            more = Process32NextW(snapshot, &mut p).is_ok();
        }
        let _ = CloseHandle(snapshot);
        conflict
    }
}

#[test]
fn recovery_marker_is_isolated_and_idempotent() {
    let root = std::env::temp_dir().join(format!(
        "crest-marker-{}-{}",
        std::process::id(),
        crate::now_ms()
    ));
    let path = root.join("safe-mode");
    mark(&path).unwrap();
    mark(&path).unwrap();
    assert_eq!(std::fs::read(&path).unwrap(), b"1");
    std::fs::remove_file(path).unwrap();
    std::fs::remove_dir(root).unwrap();
}
