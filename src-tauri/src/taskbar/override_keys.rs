//! Opt-in shell gestures. The hook never translates, stores or forwards text.
//! All filtering of titles happens inside the focused WebView.
use super::desktop;
use std::sync::{
    atomic::{AtomicBool, AtomicU32, Ordering::SeqCst},
    mpsc, Mutex, OnceLock,
};
use tauri::AppHandle;
use windows::Win32::{
    Foundation::{LPARAM, LRESULT, WPARAM},
    System::Threading::GetCurrentThreadId,
    UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*},
};
static WIN: AtomicBool = AtomicBool::new(false);
static ALT: AtomicBool = AtomicBool::new(false);
static ACTIVE: AtomicBool = AtomicBool::new(false);
static THREAD: AtomicU32 = AtomicU32::new(0);
static CONFIG: Mutex<()> = Mutex::new(());
static SEND: OnceLock<mpsc::Sender<&'static str>> = OnceLock::new();

#[derive(Default)]
struct Keys {
    win: Option<u32>,
    chord: bool,
    shift: bool,
    ctrl: bool,
    session: AltSession,
}
impl Keys {
    fn update(&mut self, key: u32, down: bool) -> bool {
        match key {
            0x10 | 0xa0 | 0xa1 => self.shift = down,
            0x11 | 0xa2 | 0xa3 => self.ctrl = down,
            0x5b | 0x5c => {
                if !down {
                    let tap = self.win.take() == Some(key) && !self.chord;
                    self.chord = false;
                    return tap;
                }
                if self.win.is_none() {
                    self.win = Some(key);
                    self.chord = self.ctrl || self.shift;
                } else if self.win != Some(key) {
                    self.chord = true;
                }
                return false;
            }
            _ => {}
        }
        if down && self.win.is_some() {
            self.chord = true;
        }
        false
    }
}

// Decide who handles the gesture on the first Tab. A focus change while Alt is
// held must never split a single gesture between Crest and Windows.
#[derive(Default)]
struct AltSession {
    owner: Option<bool>,
    swallowed: bool,
    held: u8,
}

#[derive(Debug, PartialEq)]
enum Route {
    Pass,
    Swallow,
    Step,
    Finish,
}

impl AltSession {
    fn route(&mut self, key: u32, down: bool, flag: bool, enabled: bool) -> Route {
        let mask = match key {
            0x12 | 0xa4 => 1,
            0xa5 => 2,
            _ => 0,
        };
        if mask != 0 {
            if down {
                self.held |= mask;
            } else {
                self.held &= !mask;
                if self.held == 0 && self.owner.take() == Some(true) {
                    return Route::Finish;
                }
            }
        }
        if key != 9 {
            return Route::Pass;
        }
        if !down {
            return if std::mem::take(&mut self.swallowed) {
                Route::Swallow
            } else {
                Route::Pass
            };
        }
        if !flag && self.held == 0 {
            return if self.swallowed {
                Route::Swallow
            } else {
                Route::Pass
            };
        }
        if *self.owner.get_or_insert(enabled) {
            self.swallowed = true;
            return Route::Step;
        }
        Route::Pass
    }
}

thread_local! { static STATE:std::cell::RefCell<Keys>=std::cell::RefCell::new(Keys::default()); }

pub fn cancel() {
    ACTIVE.store(false, SeqCst);
}
pub fn stop() {
    WIN.store(false, SeqCst);
    ALT.store(false, SeqCst);
    cancel();
    let id = THREAD.swap(0, SeqCst);
    if id != 0 {
        unsafe {
            let _ = PostThreadMessageW(id, WM_QUIT, WPARAM(0), LPARAM(0));
        }
    }
}

fn send(action: &'static str) -> bool {
    SEND.get().is_some_and(|tx| tx.send(action).is_ok())
}

// Mask only the bare key release. Original Win-down and all chord events pass
// straight through. No synthetic input is used to type or activate another app.
fn release_win(key: u32) -> bool {
    let press = |vk, flags| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(vk),
                dwFlags: flags,
                ..Default::default()
            },
        },
    };
    let seq = [
        press(0xe8, KEYBD_EVENT_FLAGS(0)),
        press(0xe8, KEYEVENTF_KEYUP),
        press(key as u16, KEYEVENTF_EXTENDEDKEY | KEYEVENTF_KEYUP),
    ];
    unsafe { SendInput(&seq, size_of::<INPUT>() as i32) == 3 }
}

unsafe extern "system" fn hook(code: i32, w: WPARAM, l: LPARAM) -> LRESULT {
    let pass = || unsafe { CallNextHookEx(None, code, w, l) };
    if code != 0 || THREAD.load(SeqCst) != unsafe { GetCurrentThreadId() } {
        return pass();
    }
    let k = unsafe { &*(l.0 as *const KBDLLHOOKSTRUCT) };
    if k.flags.contains(LLKHF_INJECTED) {
        return pass();
    }
    let down = matches!(w.0 as u32, WM_KEYDOWN | WM_SYSKEYDOWN);
    let alt = k.flags.contains(LLKHF_ALTDOWN);
    let ready = desktop::ready();
    let (tap, shift, route) = STATE.with_borrow_mut(|s| {
        let tap = s.update(k.vkCode, down);
        let enabled = ready && ALT.load(SeqCst) && !s.ctrl && s.win.is_none();
        (tap, s.shift, s.session.route(k.vkCode, down, alt, enabled))
    });
    if tap && ready && !alt && WIN.load(SeqCst) && release_win(k.vkCode) {
        let _ = send("search");
        return LRESULT(1);
    }
    match route {
        Route::Step => {
            ACTIVE.store(true, SeqCst);
            if send(if shift { "previous" } else { "next" }) {
                return LRESULT(1);
            }
            cancel();
            STATE.with_borrow_mut(|s| {
                s.session.owner = Some(false);
                s.session.swallowed = false;
            });
        }
        Route::Swallow => return LRESULT(1),
        Route::Finish if ACTIVE.swap(false, SeqCst) => {
            let _ = send("commit");
        }
        _ => {}
    }
    pass()
}

#[tauri::command]
pub async fn desktop_bind(
    app: AppHandle,
    win: bool,
    alt: bool,
    suspended: bool,
) -> Result<(), String> {
    let _guard = CONFIG.lock().unwrap();
    if !win && !alt {
        stop();
        return Ok(());
    }
    // Suspension (gaming, fullscreen or editing a shortcut) only gates new gestures.
    if THREAD.load(SeqCst) != 0 {
        WIN.store(win && !suspended, SeqCst);
        ALT.store(alt && !suspended, SeqCst);
        return Ok(());
    }
    if crate::recovery::other_manager() {
        stop();
        return Err("conflict".into());
    }
    desktop::warm(&app)?;
    WIN.store(win && !suspended, SeqCst);
    ALT.store(alt && !suspended, SeqCst);
    SEND.get_or_init(|| {
        // Only control messages cross this channel. Never drop a key release
        // when the shell is busy rendering an earlier step.
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            while let Ok(action) = rx.recv() {
                if matches!(action, "next" | "previous") && !desktop::is_open() {
                    // A quick tap should go directly to the other app without ever flashing a panel.
                    if let Ok(second) = rx.recv_timeout(std::time::Duration::from_millis(78)) {
                        if second == "commit" && desktop::quick_switch(action == "previous") {
                            continue;
                        }
                        desktop::request(&app, action);
                        desktop::request(&app, second);
                        continue;
                    }
                }
                desktop::request(&app, action);
            }
        });
        tx
    });
    let (tx, rx) = mpsc::channel();
    std::thread::spawn(move || unsafe {
        let mut msg = MSG::default();
        let _ = PeekMessageW(&mut msg, None, 0, 0, PM_NOREMOVE);
        let Ok(hook) = SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook), None, 0) else {
            return;
        };
        let id = GetCurrentThreadId();
        THREAD.store(id, SeqCst);
        if tx.send(()).is_ok() {
            while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
        let _ = UnhookWindowsHookEx(hook);
        let _ = THREAD.compare_exchange(id, 0, SeqCst, SeqCst);
    });
    rx.recv_timeout(std::time::Duration::from_secs(1))
        .map_err(|_| "unavailable".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn crest_owns_repeat_tab_and_final_key_up_even_after_focus_changes() {
        let mut s = AltSession::default();
        assert_eq!(s.route(0xa4, true, false, true), Route::Pass);
        assert_eq!(s.route(9, true, false, true), Route::Step);
        assert_eq!(s.route(9, false, true, false), Route::Swallow);
        assert_eq!(s.route(9, true, true, false), Route::Step);
        assert_eq!(s.route(0xa4, false, false, false), Route::Finish);
        assert_eq!(s.route(9, false, false, false), Route::Swallow);
        assert_eq!(s.route(0xa4, false, false, false), Route::Pass);
        assert_eq!(s.route(9, true, false, true), Route::Pass);
    }
    #[test]
    fn windows_keeps_a_suspended_gesture_until_release() {
        let mut s = AltSession::default();
        assert_eq!(s.route(9, true, true, false), Route::Pass);
        assert_eq!(s.route(9, false, true, true), Route::Pass);
        assert_eq!(s.route(9, true, true, true), Route::Pass);
        assert_eq!(s.route(0xa5, false, false, true), Route::Pass);
        assert_eq!(s.route(9, true, true, true), Route::Step);
        assert_eq!(s.route(0xa5, false, false, true), Route::Finish);
    }
    #[test]
    fn chords_are_never_taps() {
        for key in [69, 76, 82, 68, 9, 49, 88, 0xa0, 0xa2] {
            let mut s = Keys::default();
            assert!(!s.update(0x5b, true));
            s.update(key, true);
            s.update(key, false);
            assert!(!s.update(0x5b, false));
            s.update(0x5c, true);
            assert!(s.update(0x5c, false));
        }
    }
}
