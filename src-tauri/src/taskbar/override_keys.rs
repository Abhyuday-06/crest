//! Opt-in shell gestures. The hook never translates, stores or forwards text.
//! All filtering of titles happens inside the focused WebView.
use super::desktop;
use std::sync::{
    atomic::{AtomicBool, AtomicU32, Ordering::SeqCst},
    mpsc, Mutex, OnceLock,
};
use tauri::AppHandle;
use windows::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, WPARAM},
    System::Threading::GetCurrentThreadId,
    UI::{
        Accessibility::{SetWinEventHook, UnhookWinEvent, HWINEVENTHOOK},
        Input::KeyboardAndMouse::*,
        WindowsAndMessaging::*,
    },
};
static WIN: AtomicBool = AtomicBool::new(false);
static ALT: AtomicBool = AtomicBool::new(false);
static SNIP: AtomicBool = AtomicBool::new(false);
static PRINT_SNIPS: AtomicBool = AtomicBool::new(false);
static ACTIVE: AtomicBool = AtomicBool::new(false);
static THREAD: AtomicU32 = AtomicU32::new(0);
static CONFIG: Mutex<()> = Mutex::new(());
static SEND: OnceLock<mpsc::Sender<desktop::Action>> = OnceLock::new();

#[derive(Default)]
struct Keys {
    win: Option<u32>,
    chord: bool,
    shift: bool,
    ctrl: bool,
    session: AltSession,
    snip_key: Option<u32>,
}

fn print_opens_snipping_tool() -> bool {
    use windows::core::w;
    use windows::Win32::{Foundation::ERROR_SUCCESS, System::Registry::*};
    let (mut value, mut size) = (0u32, 4u32);
    let status = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            w!("Control Panel\\Keyboard"),
            w!("PrintScreenKeyForSnippingEnabled"),
            RRF_RT_REG_DWORD,
            None,
            Some(&mut value as *mut u32 as *mut _),
            Some(&mut size),
        )
    };
    if status == ERROR_SUCCESS {
        value != 0
    } else {
        crate::terminal::windows_build() >= 22621
    }
}

impl Keys {
    // Leave Win+Print Screen, Alt+Print Screen, and other shortcuts alone.
    fn snip(&self, key: u32, down: bool, alt: bool) -> bool {
        down && !alt
            && !self.ctrl
            && ((key == 0x2c && !self.shift && self.win.is_none())
                || (key == 0x53 && self.shift && self.win.is_some()))
    }

    fn route_snip(
        &mut self,
        key: u32,
        down: bool,
        alt: bool,
        enabled: bool,
        print: bool,
        queue: impl FnOnce() -> bool,
    ) -> bool {
        if self.snip_key == Some(key) {
            if !down {
                self.snip_key = None;
            }
            return true;
        }
        if enabled && self.snip(key, down, alt) && (key != 0x2c || print) && queue() {
            self.snip_key = Some(key);
            return true;
        }
        false
    }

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
    native: bool,
}

#[derive(Debug, PartialEq)]
enum Route {
    Pass,
    Swallow,
    Step,
    Finish,
}

impl AltSession {
    fn windows_started(&mut self, confirmed: bool) -> bool {
        // SWITCHSTART may arrive late, or before Explorer even has a window.
        // Never hand repeated Tabs to Windows on a notification alone. If its
        // panel really does take focus, the foreground event confirms it.
        if self.owner == Some(true) && !confirmed {
            return false;
        }
        self.native = true;
        if self.held != 0 || self.owner.is_some() {
            self.owner = Some(false);
        }
        true
    }

    fn windows_ended(&mut self) {
        self.native = false;
        if self.held == 0 {
            self.owner = None;
        }
    }

    // An injected Tab must never open Windows over an already owned physical
    // gesture. Standalone synthetic gestures still belong to Windows.
    fn injected(&mut self, key: u32, down: bool, alt: bool) -> Route {
        if key == 9 && (self.owner == Some(true) || self.swallowed) {
            return Route::Swallow;
        }
        if key == 9 && down && alt {
            self.owner = Some(false);
        }
        // Focus helpers can synthesize an Alt down/up pair while the user's
        // finger is still on Alt. Only a physical release can clear held.
        if self.held == 0 && !down && matches!(key, 0x12 | 0xa4 | 0xa5) {
            return self.route(key, false, alt, false);
        }
        Route::Pass
    }

    fn route(&mut self, key: u32, down: bool, flag: bool, enabled: bool) -> Route {
        let mask = match key {
            0x12 | 0xa4 => 1,
            0xa5 => 2,
            _ => 0,
        };
        if mask != 0 {
            if down {
                // A new physical Alt press recovers if Windows missed SWITCHEND
                // on a desktop transition or a cancelled native gesture.
                if self.held == 0 && !flag {
                    self.owner = None;
                    self.native = false;
                }
                self.held |= mask;
            } else {
                self.held &= !mask;
                if self.held == 0 {
                    self.native = false;
                }
                if self.held == 0 && self.owner.take() == Some(true) {
                    return Route::Finish;
                }
            }
        }
        if key != 9 {
            return Route::Pass;
        }
        if !down {
            return if std::mem::take(&mut self.swallowed) || self.owner == Some(true) {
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
        if *self.owner.get_or_insert(enabled && !self.native) {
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
pub(super) fn holding_switch() -> bool {
    ACTIVE.load(SeqCst)
}
pub fn stop() {
    SNIP.store(false, SeqCst);
    WIN.store(false, SeqCst);
    ALT.store(false, SeqCst);
    cancel();
    desktop::invalidate_switch();
    let id = THREAD.swap(0, SeqCst);
    if id != 0 {
        unsafe {
            let _ = PostThreadMessageW(id, WM_QUIT, WPARAM(0), LPARAM(0));
        }
    }
}

fn send(action: &'static str) -> bool {
    SEND.get()
        .is_some_and(|tx| tx.send(desktop::Action::new(action)).is_ok())
}

// The event callback runs on the existing hook thread. It never waits on
// Explorer, the WebView or window enumeration.
fn yield_to_windows() {
    cancel();
    desktop::invalidate_switch();
    let _ = send("native-switch");
}

unsafe extern "system" fn native_switch(
    _: HWINEVENTHOOK,
    event: u32,
    hwnd: HWND,
    _: i32,
    _: i32,
    _: u32,
    _: u32,
) {
    if THREAD.load(SeqCst) != unsafe { GetCurrentThreadId() } {
        return;
    }
    if event == EVENT_SYSTEM_SWITCHEND {
        STATE.with_borrow_mut(|s| s.session.windows_ended());
        return;
    }
    // Some Windows 11 shell builds surface the switcher as a foreground
    // island. Check its identity on a window event, never on the key path.
    if event == EVENT_SYSTEM_FOREGROUND
        && ((!ACTIVE.load(SeqCst) && !desktop::switching())
            || hwnd != unsafe { GetForegroundWindow() })
    {
        return;
    }
    let confirmed = desktop::native_switch_visible();
    // A late notification without a real switcher can arrive between the
    // physical Alt release and the WebView's request to activate its choice.
    if !confirmed && desktop::switching() {
        return;
    }
    if (event == EVENT_SYSTEM_SWITCHSTART || confirmed)
        && STATE.with_borrow_mut(|s| s.session.windows_started(confirmed))
    {
        yield_to_windows();
    }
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
    let injected = k.flags.contains(LLKHF_INJECTED);
    let down = matches!(w.0 as u32, WM_KEYDOWN | WM_SYSKEYDOWN);
    let alt = k.flags.contains(LLKHF_ALTDOWN);
    let ready = desktop::ready();
    let (tap, shift, route) = STATE.with_borrow_mut(|s| {
        if injected {
            return (false, false, s.session.injected(k.vkCode, down, alt));
        }
        let tap = s.update(k.vkCode, down);
        if s.route_snip(
            k.vkCode,
            down,
            alt,
            SNIP.load(SeqCst) && !crate::sharing::hidden(),
            PRINT_SNIPS.load(SeqCst),
            || send("open-snip"),
        ) {
            return (false, false, Route::Swallow);
        }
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
        Route::Pass if k.vkCode == 9 && down && alt => {
            // For example Ctrl+Alt+Tab, or the first Tab before the WebView
            // was ready. Cancel pending work even before the shell event.
            yield_to_windows();
        }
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
    snip: Option<bool>,
) -> Result<(), String> {
    let _guard = CONFIG.lock().unwrap();
    if !win && !alt {
        stop();
        return Ok(());
    }
    // Only use the hook already enabled by the user. A disabled Print Screen
    // binding continues to invoke Windows' normal clipboard capture.
    PRINT_SNIPS.store(print_opens_snipping_tool(), SeqCst);
    SNIP.store(snip.unwrap_or(false) && !suspended, SeqCst);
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
        let (tx, rx) = mpsc::channel::<desktop::Action>();
        std::thread::spawn(move || {
            while let Ok(action) = rx.recv() {
                if !action.current() {
                    continue;
                }
                if matches!(action.name, "next" | "previous") && !desktop::is_open() {
                    // A quick tap should go directly to the other app without ever flashing a panel.
                    if let Ok(second) = rx.recv_timeout(std::time::Duration::from_millis(78)) {
                        if second.name == "commit"
                            && second.current()
                            && action.current()
                            && desktop::quick_switch(action)
                        {
                            continue;
                        }
                        desktop::dispatch(&app, action);
                        desktop::dispatch(&app, second);
                        continue;
                    }
                }
                desktop::dispatch(&app, action);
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
        let events = SetWinEventHook(
            EVENT_SYSTEM_SWITCHSTART,
            EVENT_SYSTEM_SWITCHEND,
            None,
            Some(native_switch),
            0,
            0,
            WINEVENT_OUTOFCONTEXT,
        );
        let foreground = SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_FOREGROUND,
            None,
            Some(native_switch),
            0,
            0,
            WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
        );
        if tx.send(()).is_ok() {
            while GetMessageW(&mut msg, None, 0, 0).0 > 0 {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
        if !events.is_invalid() {
            let _ = UnhookWinEvent(events);
        }
        if !foreground.is_invalid() {
            let _ = UnhookWinEvent(foreground);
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
    fn injected_repeats_do_not_escape_to_windows_or_move_twice() {
        let mut s = AltSession::default();
        assert_eq!(s.route(0xa4, true, false, true), Route::Pass);
        assert_eq!(s.route(9, true, true, true), Route::Step);
        assert_eq!(s.injected(9, true, true), Route::Swallow);
        assert_eq!(s.injected(9, false, true), Route::Swallow);
        assert_eq!(s.route(9, false, true, true), Route::Swallow);
        assert_eq!(s.injected(9, true, true), Route::Swallow);
        assert_eq!(s.route(0xa4, false, false, true), Route::Finish);
        assert_eq!(s.injected(9, true, true), Route::Pass);
        assert_eq!(s.route(9, true, true, true), Route::Pass);
        assert_eq!(s.injected(0xa4, false, false), Route::Pass);
        assert_eq!(s.route(9, true, false, true), Route::Pass);
    }

    #[test]
    fn holding_alt_through_focus_helpers_and_late_switch_events_keeps_every_tab() {
        for alt in [0xa4, 0xa5] {
            let mut s = AltSession::default();
            s.route(alt, true, false, true);
            assert_eq!(s.route(9, true, true, true), Route::Step);
            assert_eq!(s.route(9, false, true, true), Route::Swallow);
            for _ in 0..8 {
                assert_eq!(s.injected(0xa4, true, true), Route::Pass);
                assert_eq!(s.injected(0xa4, false, false), Route::Pass);
                assert!(!s.windows_started(false));
                s.windows_ended();
                // Even a missing ALTDOWN flag and temporary suspension must
                // not split the gesture or release an extra Tab to the shell.
                assert_eq!(s.route(9, true, false, false), Route::Step);
                assert_eq!(s.route(9, true, true, false), Route::Step);
                assert_eq!(s.route(9, false, false, false), Route::Swallow);
                assert_eq!(s.route(9, false, true, true), Route::Swallow);
            }
            assert_eq!(s.route(alt, false, false, true), Route::Finish);
            assert_eq!(s.route(9, true, false, true), Route::Pass);
        }
    }

    #[test]
    fn physical_windows_gesture_cannot_be_reclaimed_after_a_synthetic_release() {
        let mut s = AltSession::default();
        s.route(0xa4, true, false, false);
        assert_eq!(s.route(9, true, true, false), Route::Pass);
        assert_eq!(s.injected(0xa4, false, false), Route::Pass);
        assert_eq!(s.route(9, true, true, true), Route::Pass);
        assert_eq!(s.route(0xa4, false, false, true), Route::Pass);
    }

    #[test]
    fn system_switch_start_cancels_commit_and_owns_the_rest_of_the_gesture() {
        let mut s = AltSession::default();
        s.route(0xa4, true, false, true);
        assert_eq!(s.route(9, true, true, true), Route::Step);
        assert!(s.windows_started(true));
        assert_eq!(s.route(9, false, true, true), Route::Swallow);
        assert_eq!(s.route(9, true, true, true), Route::Pass);
        s.windows_ended();
        assert_eq!(s.route(9, true, true, true), Route::Pass);
        assert_eq!(s.route(0xa4, false, false, true), Route::Pass);
        s.route(0xa4, true, false, true);
        assert_eq!(s.route(9, true, true, true), Route::Step);
        assert_eq!(s.route(0xa4, false, false, true), Route::Finish);
    }

    #[test]
    fn missed_native_end_recovers_on_a_new_press_and_both_alts_must_lift() {
        let mut s = AltSession::default();
        assert!(s.windows_started(false));
        assert_eq!(s.route(9, true, true, true), Route::Pass);
        s.route(0xa4, true, false, true);
        s.route(0xa5, true, true, true);
        assert_eq!(s.route(9, true, true, true), Route::Step);
        assert_eq!(s.route(0xa4, false, true, true), Route::Pass);
        assert_eq!(s.route(0xa5, false, false, true), Route::Finish);
    }

    #[test]
    fn snip_only_recognizes_print_screen_and_win_shift_s() {
        let mut keys = Keys::default();
        assert!(keys.snip(0x2c, true, false));
        assert!(!keys.snip(0x53, true, false));
        keys.update(0x5b, true);
        keys.update(0xa0, true);
        assert!(keys.snip(0x53, true, false));
        assert!(!keys.snip(0x53, false, false));
        assert!(!keys.snip(0x53, true, true));
        assert!(!keys.snip(0x54, true, false));
        assert!(!keys.update(0x5b, false));
    }

    #[test]
    fn snip_opens_once_and_only_for_the_enabled_system_chord() {
        let mut k = Keys::default();
        assert!(!k.route_snip(0x2c, true, false, false, true, || panic!()));
        assert!(!k.route_snip(0x2c, true, false, true, false, || panic!()));
        assert!(!k.route_snip(0x2c, true, false, true, true, || false));
        assert!(k.route_snip(0x2c, true, false, true, true, || true));
        assert!(k.route_snip(0x2c, true, false, true, true, || panic!()));
        assert!(k.route_snip(0x2c, false, false, false, false, || panic!()));
        assert!(!k.route_snip(0x2c, true, true, true, true, || panic!()));
        k.update(0x5b, true);
        assert!(!k.route_snip(0x2c, true, false, true, true, || panic!()));
        k.update(0xa0, true);
        k.update(0x53, true);
        assert!(k.route_snip(0x53, true, false, true, false, || true));
        assert!(k.route_snip(0x53, false, false, true, false, || panic!()));
        assert!(!k.update(0x5b, false));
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
