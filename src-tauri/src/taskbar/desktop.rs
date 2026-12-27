//! A separate, lazily opened search surface. Its native commands only
//! activate a still-eligible window from the most recent enumeration.
mod focus;
mod input;
use super::{preview, tasks};
use crate::{display, launcher, mixer};
use std::sync::{
    atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering::SeqCst},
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
static PENDING: Mutex<Vec<Action>> = Mutex::new(Vec::new());
static SWITCHING: AtomicBool = AtomicBool::new(false);
static SHOWN_GENERATION: AtomicU32 = AtomicU32::new(0);
static GENERATION: AtomicU32 = AtomicU32::new(0);
// Unlike GENERATION (Windows takeover), this changes on every open and close.
static PANEL_SESSION: AtomicU32 = AtomicU32::new(0);

// A Windows switch can begin while the worker waits to disambiguate a quick tap,
// or while the main thread is positioning the WebView. Invalidate both queues.
#[derive(Clone, Copy)]
pub(super) struct Action {
    pub name: &'static str,
    generation: u32,
}

impl Action {
    pub(super) fn new(name: &'static str) -> Self {
        Self {
            name,
            generation: GENERATION.load(SeqCst),
        }
    }

    fn switching(self) -> bool {
        matches!(self.name, "next" | "previous" | "switch" | "commit")
    }

    fn valid_for(self, generation: u32) -> bool {
        !self.switching() || self.generation == generation
    }

    pub(super) fn current(self) -> bool {
        self.valid_for(GENERATION.load(SeqCst))
    }
}

pub(super) fn invalidate_switch() {
    GENERATION.fetch_add(1, SeqCst);
}

pub(super) fn is_open() -> bool {
    OPEN.load(SeqCst)
}

pub(super) fn switching() -> bool {
    SWITCHING.load(SeqCst)
}

pub(super) fn native_switch_visible() -> bool {
    let hwnd = unsafe { GetForegroundWindow() };
    if hwnd.is_invalid() || !unsafe { IsWindowVisible(hwnd) }.as_bool() {
        return false;
    }
    // Ignore Explorer's invisible ForegroundStaging transition and small
    // calendar/volume flyouts that share the Windows 11 host class.
    match display::class_name(hwnd).as_str() {
        "MultitaskingViewFrame" | "#32771" => true,
        "XamlExplorerHostIslandWindow" => display::switcher(hwnd),
        _ => false,
    }
}

pub(super) fn quick_switch(action: Action) -> bool {
    if !action.current() || native_switch_visible() {
        return true;
    }
    let reverse = action.name == "previous";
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
    if !action.current() || unsafe { GetForegroundWindow() } != original {
        return true;
    }
    pid != 0
        && display::window_pid(h) == pid
        && tasks::listable(h, own)
        && switch_target(h, pid, action.generation).is_ok()
}

// SetForegroundWindow can succeed before the other input queue activates
// its window. Hiding the panel immediately can restore the old app instead.
// Run only on the control worker or an async command, never on the UI thread.
fn switch_target(hwnd: HWND, pid: u32, generation: u32) -> Result<(), String> {
    let root = |h| unsafe { GetAncestor(h, GA_ROOTOWNER) };
    let original = unsafe { GetForegroundWindow() };
    let target = root(hwnd);
    if target.is_invalid() || pid == 0 {
        return Err("gone".into());
    }
    for attempt in 0..2 {
        if generation != GENERATION.load(SeqCst) || native_switch_visible() {
            return Err("superseded".into());
        }
        if display::window_pid(hwnd) != pid || !tasks::listable(hwnd, std::process::id()) {
            return Err("gone".into());
        }
        if attempt > 0 && unsafe { GetForegroundWindow() } != original {
            return Err("superseded".into());
        }
        // Use the same recovery as clicking an app's taskbar button when the
        // first foreground request is refused, including minimized apps.
        let _ = tasks::bring(hwnd);
        for _ in 0..16 {
            if root(unsafe { GetForegroundWindow() }) == target
                && !unsafe { IsIconic(hwnd) }.as_bool()
            {
                return Ok(());
            }
            if generation != GENERATION.load(SeqCst) {
                return Err("superseded".into());
            }
            std::thread::sleep(std::time::Duration::from_millis(8));
        }
    }
    Err("refused".into())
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
pub async fn desktop_activate(
    app: AppHandle,
    id: isize,
    switcher: Option<bool>,
) -> Result<(), String> {
    // Alt may have been released while the list was loading. Never let that
    // delayed IPC steal the foreground back after native takeover or blur.
    if switcher == Some(true)
        && (!SWITCHING.load(SeqCst) || SHOWN_GENERATION.load(SeqCst) != GENERATION.load(SeqCst))
    {
        return Err("superseded".into());
    }
    if switcher == Some(true) && native_switch_visible() {
        invalidate_switch();
        close(&app, false);
        return Err("superseded".into());
    }
    if !allowed(id) {
        return Err("gone".into());
    }
    if switcher != Some(true) {
        return tasks::activate(HWND(id as _));
    }
    let generation = SHOWN_GENERATION.load(SeqCst);
    let pid = display::window_pid(HWND(id as _));
    tauri::async_runtime::spawn_blocking(move || {
        if !switching() || generation != SHOWN_GENERATION.load(SeqCst) || !allowed(id) {
            return Err("superseded".into());
        }
        switch_target(HWND(id as _), pid, generation)
    })
    .await
    .map_err(|_| "refused".to_owned())?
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
    let hwnd = w.hwnd().map_err(|e| e.to_string())?.0 as isize;
    let events = app.clone();
    w.with_webview(move |view| {
        let _ = input::install(
            &view.controller(),
            move || {
                switching()
                    && is_open()
                    && SHOWN_GENERATION.load(SeqCst) == GENERATION.load(SeqCst)
                    && unsafe { GetForegroundWindow() }.0 as isize == hwnd
            },
            move |key| {
                let _ = events.emit_to(
                    "desktop",
                    "desktop://action",
                    serde_json::json!({ "key": key }),
                );
            },
        );
    })
    .map_err(|e| e.to_string())?;
    let handle = app.clone();
    w.on_window_event(move |e| match e {
        WindowEvent::Focused(false) if is_open() => panel_blur(&handle, hwnd),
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

fn blur_dismisses(session: u32, current: u32, panel: isize, foreground: isize) -> bool {
    session == current && foreground != panel
}

// On Windows, Tauri forwards WebView2 LostFocus as a window blur. The child
// can lose focus during activation even while the host stays in front.
fn panel_blur(app: &AppHandle, hwnd: isize) {
    if !switching() {
        return close(app, false);
    }
    let session = PANEL_SESSION.load(SeqCst);
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_millis(32)).await;
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let front = unsafe { GetForegroundWindow() }.0 as isize;
            if is_open()
                && switching()
                && blur_dismisses(session, PANEL_SESSION.load(SeqCst), hwnd, front)
            {
                close(&handle, false);
            }
        });
    });
}

fn close(app: &AppHandle, restore: bool) {
    PANEL_SESSION.fetch_add(1, SeqCst);
    let was_switching = SWITCHING.swap(false, SeqCst);
    let restore =
        restore && (!was_switching || SHOWN_GENERATION.load(SeqCst) == GENERATION.load(SeqCst));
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
        if action.current() {
            let _ = app.emit_to("desktop", "desktop://action", action.name);
        }
    }
}

#[tauri::command]
pub fn desktop_open(app: AppHandle, switcher: bool) {
    request(&app, if switcher { "switch" } else { "search" });
}

pub(crate) fn prepare_snip(app: &AppHandle) {
    if !crate::sharing::hidden() {
        let _ = app.emit("glass://snip", ());
    }
}

// Both the physical shortcut and Crest's capture button use this path. The
// WebViews must stop sampling before Windows freezes its first frame.
async fn open_snip(app: AppHandle) -> Result<(), String> {
    static OPENING: AtomicBool = AtomicBool::new(false);
    if OPENING.swap(true, SeqCst) {
        return Ok(());
    }
    struct Reset;
    impl Drop for Reset {
        fn drop(&mut self) {
            OPENING.store(false, SeqCst);
        }
    }
    let _reset = Reset;
    prepare_snip(&app);
    tauri::async_runtime::spawn_blocking(move || {
        if !crate::sharing::hidden() {
            let handles: Vec<_> = app
                .webview_windows()
                .into_iter()
                .filter(|(label, _)| label == "notch" || label.starts_with("taskbar"))
                .filter_map(|(_, w)| w.hwnd().ok())
                .collect();
            let ready = || {
                handles.iter().all(|&h| {
                    let mut flag = 0;
                    !unsafe { IsWindowVisible(h) }.as_bool()
                        || (unsafe { GetWindowDisplayAffinity(h, &mut flag) }.is_ok()
                            && flag == WDA_NONE.0)
                })
            };
            // Give the auto-hidden bar a paint even on systems without live glass.
            std::thread::sleep(std::time::Duration::from_millis(160));
            // A single successful query can precede the actual compositor
            // update. Require a stable interval, including after a cold start.
            let mut stable = 0;
            for i in 0..40 {
                stable = if ready() { stable + 1 } else { 0 };
                if stable >= 4 || crate::sharing::hidden() {
                    break;
                }
                if i == 12 {
                    prepare_snip(&app);
                }
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
            let _ = unsafe { windows::Win32::Graphics::Dwm::DwmFlush() };
        }
        crate::open_url("ms-screenclip:")
    })
    .await
    .map_err(|_| "open-failed".to_string())?
}

pub fn request(app: &AppHandle, action: &'static str) {
    dispatch(app, Action::new(action));
}

fn show_panel(w: &WebviewWindow, action: Action) -> tauri::Result<()> {
    w.show()?;
    if !matches!(action.name, "next" | "previous") {
        return w.set_focus();
    }
    // Tao's set_focus fallback synthesizes an Alt press and release when
    // Windows declines focus. Never inject modifiers into a held gesture.
    // Even if focus is declined, the hook still handles Tab and Alt-up.
    let hwnd = w.hwnd()?;
    if action.current() && !native_switch_visible() && unsafe { GetForegroundWindow() } != hwnd {
        let _ = unsafe { SetForegroundWindow(hwnd) };
    }
    // The host is created hidden and unfocused. Giving the top-level window
    // foreground status alone does not always focus its WebView2 child.
    if action.current() && unsafe { GetForegroundWindow() } == hwnd {
        let _ = w.with_webview(|view| unsafe {
            use webview2_com::Microsoft::Web::WebView2::Win32::COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC;
            let _ = view.controller().MoveFocus(COREWEBVIEW2_MOVE_FOCUS_REASON_PROGRAMMATIC);
        });
    }
    Ok(())
}

// Only after the panel has been shown and its first action dispatched.
// Never wait on the UI thread, keyboard hook or the Tab/commit worker.
fn request_keyboard(w: &WebviewWindow, action: Action) {
    let Ok(hwnd) = w.hwnd() else { return };
    let panel = hwnd.0 as isize;
    let original = ORIGINAL.load(SeqCst);
    let session = PANEL_SESSION.load(SeqCst);
    let current = move || {
        super::override_keys::holding_switch()
            && switching()
            && is_open()
            && action.current()
            && PANEL_SESSION.load(SeqCst) == session
    };
    if !current()
        || original == 0
        || original == panel
        || unsafe { GetForegroundWindow() }.0 as isize != original
    {
        return;
    }
    let _ = std::thread::Builder::new()
        .name("switcher-focus".into())
        .spawn(move || {
            focus::request(HWND(panel as _), HWND(original as _), current);
        });
}

pub(super) fn dispatch(app: &AppHandle, message: Action) {
    let action = message.name;
    if action == "open-snip" {
        let handle = app.clone();
        tauri::async_runtime::spawn(async move {
            let _ = open_snip(handle).await;
        });
        return;
    }
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        if action == "native-switch" {
            // Windows already selected its own target. Never restore focus over it.
            if switching() && SHOWN_GENERATION.load(SeqCst) != GENERATION.load(SeqCst) {
                close(&handle, false);
            }
            return;
        }
        if !message.current() || (action == "commit" && !SWITCHING.load(SeqCst)) {
            return;
        }
        if message.switching() && native_switch_visible() {
            invalidate_switch();
            if switching() {
                close(&handle, false);
            }
            return;
        }
        let Ok(w) = ensure(&handle) else {
            super::override_keys::stop();
            return;
        };
        SHOWN_GENERATION.store(message.generation, SeqCst);
        SWITCHING.store(message.switching(), SeqCst);
        let opening = !OPEN.swap(true, SeqCst);
        if opening {
            PANEL_SESSION.fetch_add(1, SeqCst);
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
            if !message.current() || (message.switching() && native_switch_visible()) {
                close(&handle, false);
                return;
            }
            if show_panel(&w, message).is_err() {
                // A transient foreground refusal must not disable all subsequent gestures.
                close(&handle, false);
                return;
            }
        }
        if !message.current() || (message.switching() && native_switch_visible()) {
            close(&handle, false);
            return;
        }
        if ready() {
            let _ = handle.emit_to("desktop", "desktop://action", action);
            if opening && matches!(action, "next" | "previous") {
                request_keyboard(&w, message);
            }
        } else {
            let mut q = PENDING.lock().unwrap();
            if q.len() < 32 {
                q.push(message);
            }
        }
    });
}

#[tauri::command]
pub async fn desktop_action(app: AppHandle, action: String) -> Result<(), String> {
    match action.as_str() {
        "lock" => crate::quick::quick_power(action),
        "capture" => open_snip(app).await,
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

#[cfg(test)]
mod switch_tests {
    use super::{blur_dismisses, Action};

    #[test]
    fn switching_focus_within_the_panel_or_reopening_cannot_cancel_alt_tab() {
        let (panel, other) = (42, 77);
        assert!(!blur_dismisses(1, 1, panel, panel));
        assert!(!blur_dismisses(1, 2, panel, other));
        assert!(blur_dismisses(2, 2, panel, other));
    }

    #[test]
    fn native_takeover_invalidates_all_queued_switch_actions_but_not_other_commands() {
        for name in ["next", "previous", "switch", "commit"] {
            let action = Action {
                name,
                generation: 20,
            };
            assert!(action.valid_for(20));
            assert!(!action.valid_for(21));
        }
        for name in ["open-snip", "search", "native-switch"] {
            assert!(Action {
                name,
                generation: 20
            }
            .valid_for(21));
        }
    }
}
