//! A separate, lazily opened search surface. Its native commands only
//! activate a still-eligible window from the most recent enumeration.
use super::{preview, tasks};
use crate::{display, launcher, mixer};
use std::sync::{
    atomic::{AtomicBool, AtomicIsize, Ordering::SeqCst},
    Mutex,
};
use tauri::{AppHandle, Emitter, Manager, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use windows::Win32::Foundation::HWND;
use windows::Win32::Graphics::Gdi::{MonitorFromWindow, MONITOR_DEFAULTTONEAREST};
use windows::Win32::UI::WindowsAndMessaging::*;

static LIST: Mutex<Vec<(isize, u32)>> = Mutex::new(Vec::new());
static ORIGINAL: AtomicIsize = AtomicIsize::new(0);
static READY: AtomicBool = AtomicBool::new(false);
static OPEN: AtomicBool = AtomicBool::new(false);
static PENDING: Mutex<Vec<&'static str>> = Mutex::new(Vec::new());

pub(super) fn is_open() -> bool {
    OPEN.load(SeqCst)
}

pub(super) fn quick_switch(reverse: bool) -> bool {
    let original = unsafe { GetForegroundWindow() };
    let mut next = unsafe { GetTopWindow(None) };
    let own = std::process::id();
    let mut seen = std::collections::HashSet::new();
    let mut target = None;
    while let Ok(h) = next {
        if h.is_invalid() || !seen.insert(h.0 as isize) || seen.len() > 4096 {
            break;
        }
        next = unsafe { GetWindow(h, GW_HWNDNEXT) };
        if h == original || !tasks::listable(h, own) || tasks::title(h).trim().is_empty() {
            continue;
        }
        target = Some((h, display::window_pid(h)));
        if !reverse {
            break;
        }
    }
    let Some((h, pid)) = target else {
        return true;
    };
    if unsafe { GetForegroundWindow() } != original {
        return true;
    }
    pid != 0
        && display::window_pid(h) == pid
        && tasks::listable(h, own)
        && tasks::activate(h).is_ok()
}

fn app_icon(path: &str) -> Option<String> {
    use std::{collections::HashMap, sync::LazyLock};
    static CACHE: LazyLock<Mutex<HashMap<String, String>>> = LazyLock::new(Default::default);
    if path.is_empty() {
        return None;
    }
    if let Some(icon) = CACHE.lock().unwrap().get(path).cloned() {
        return Some(icon);
    }
    let icon = launcher::icon_png(path)?;
    let mut cache = CACHE.lock().unwrap();
    if cache.len() >= 96 {
        cache.clear();
    }
    cache.insert(path.to_owned(), icon.clone());
    Some(icon)
}

#[derive(serde::Serialize)]
pub struct Entry {
    id: isize,
    title: String,
    app: String,
    icon: Option<String>,
}

pub(super) fn allowed(id: isize) -> bool {
    let h = HWND(id as _);
    let pid = display::window_pid(h);
    pid != 0 && tasks::listable(h, std::process::id()) && LIST.lock().unwrap().contains(&(id, pid))
}

#[tauri::command]
pub async fn desktop_list() -> Vec<Entry> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut entries = Vec::new();
        let mut seen = std::collections::HashSet::new();
        let mut ids = Vec::new();
        let mut paths = std::collections::HashMap::new();
        // Top to bottom in Z order, with the original foreground window first.
        let mut next = unsafe { GetTopWindow(None) };
        while let Ok(h) = next {
            let id = h.0 as isize;
            if id == 0 || !seen.insert(id) || seen.len() > 4096 {
                break;
            }
            next = unsafe { GetWindow(h, GW_HWNDNEXT) };
            if !tasks::listable(h, std::process::id()) {
                continue;
            }
            let title = tasks::title(h);
            if title.trim().is_empty() {
                continue;
            }
            let pid = display::window_pid(h);
            let path = paths
                .entry(pid)
                .or_insert_with(|| mixer::process_path(pid).unwrap_or_default());
            let app = std::path::Path::new(path.as_str())
                .file_stem()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned();
            let icon = app_icon(path);
            ids.push((id, pid));
            entries.push(Entry {
                id,
                title,
                app,
                icon,
            });
        }
        *LIST.lock().unwrap() = ids;
        let original = ORIGINAL.load(SeqCst);
        if let Some(at) = entries.iter().position(|e| e.id == original) {
            let front = entries.remove(at);
            entries.insert(0, front);
        }
        entries
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
pub fn desktop_activate(id: isize) -> Result<(), String> {
    if !allowed(id) {
        return Err("gone".into());
    }
    tasks::activate(HWND(id as _))
}

fn ensure(app: &AppHandle) -> Result<WebviewWindow, String> {
    if let Some(w) = app.get_webview_window("desktop") {
        return Ok(w);
    }
    let config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == "desktop")
        .ok_or("config")?;
    let mut builder = WebviewWindowBuilder::from_config(app, config)
        .map_err(|e| e.to_string())?
        .on_navigation(crate::own_page);
    if let Some(dir) = crate::portable::data_dir() {
        builder = builder.data_directory(dir);
    }
    READY.store(false, SeqCst);
    let w = builder.build().map_err(|e| e.to_string())?;
    let handle = app.clone();
    w.on_window_event(move |e| match e {
        WindowEvent::Focused(false) if OPEN.load(SeqCst) => close(&handle, false),
        WindowEvent::Destroyed => {
            READY.store(false, SeqCst);
            close(&handle, false);
        }
        _ => {}
    });
    Ok(w)
}

pub(crate) fn warm(app: &AppHandle) -> Result<(), String> {
    ensure(app).map(|_| ())
}

fn close(app: &AppHandle, restore: bool) {
    super::override_keys::cancel();
    PENDING.lock().unwrap().clear();
    preview::clear("desktop");
    if !OPEN.swap(false, SeqCst) {
        return;
    }
    if let Some(w) = app.get_webview_window("desktop") {
        let _ = w.emit_to("desktop", "desktop://action", "close");
        let _ = w.hide();
    }
    let id = ORIGINAL.swap(0, SeqCst);
    if restore && id != 0 && tasks::listable(HWND(id as _), std::process::id()) {
        let _ = tasks::activate(HWND(id as _));
    }
}

#[tauri::command]
pub fn desktop_close(app: AppHandle, restore: bool) {
    close(&app, restore);
}

pub fn ready() -> bool {
    READY.load(SeqCst)
}

#[tauri::command]
pub fn desktop_ready(app: AppHandle) {
    READY.store(true, SeqCst);
    for action in std::mem::take(&mut *PENDING.lock().unwrap()) {
        let _ = app.emit_to("desktop", "desktop://action", action);
    }
}

#[tauri::command]
pub fn desktop_open(app: AppHandle, switcher: bool) {
    request(&app, if switcher { "switch" } else { "search" });
}

pub fn request(app: &AppHandle, action: &'static str) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if action == "commit" && !OPEN.load(SeqCst) {
            return;
        }
        let Ok(w) = ensure(&handle) else {
            super::override_keys::stop();
            return;
        };
        if !OPEN.swap(true, SeqCst) {
            let fg = unsafe { GetForegroundWindow() };
            ORIGINAL.store(fg.0 as isize, SeqCst);
            let monitor = unsafe { MonitorFromWindow(fg, MONITOR_DEFAULTTONEAREST) };
            if let Some((_, work)) = display::monitor_rect(monitor) {
                let scale = handle
                    .available_monitors()
                    .unwrap_or_default()
                    .into_iter()
                    .find(|m| {
                        m.position().x <= work.left
                            && m.position().y <= work.top
                            && m.position().x + m.size().width as i32 > work.left
                            && m.position().y + m.size().height as i32 > work.top
                    })
                    .map_or(1., |m| m.scale_factor());
                let width = ((720. * scale) as i32)
                    .min(work.right - work.left - 16)
                    .max(240);
                let height = ((450. * scale) as i32)
                    .min(work.bottom - work.top - 16)
                    .max(200);
                let _ = w.set_position(tauri::PhysicalPosition::new(
                    (work.left + work.right - width) / 2,
                    (work.top + work.bottom - height) / 2,
                ));
                let _ = w.set_size(tauri::PhysicalSize::new(width as u32, height as u32));
            }
            if w.show().and_then(|_| w.set_focus()).is_err() {
                close(&handle, true);
                super::override_keys::stop();
                return;
            }
        }
        if ready() {
            let _ = handle.emit_to("desktop", "desktop://action", action);
        } else {
            let mut q = PENDING.lock().unwrap();
            if q.len() < 32 {
                q.push(action);
            }
        }
    });
}

#[tauri::command]
pub async fn desktop_action(action: String) -> Result<(), String> {
    match action.as_str() {
        "lock" => crate::quick::quick_power(action),
        "capture" => crate::open_url("ms-screenclip:"),
        _ => Err("unsupported".into()),
    }
}

#[tauri::command]
pub async fn desktop_stats() -> (u64, Option<String>) {
    // UDP connect selects an interface without transmitting a packet.
    let address = std::net::UdpSocket::bind("0.0.0.0:0").ok().and_then(|s| {
        s.connect("192.0.2.1:9").ok()?;
        Some(s.local_addr().ok()?.ip().to_string())
    });
    (sysinfo::System::uptime(), address)
}
