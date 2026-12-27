//! Windows can leave the previous app in the foreground even after a physical
//! Alt+Tab. Try a single private shortcut while the user is still holding Alt.
//! This runs on a short-lived thread with its own queue. Failure never closes
//! the panel, consumes a Tab, or changes who handles Alt release.
use std::time::{Duration, Instant};
use windows::Win32::{
    Foundation::HWND,
    UI::{Input::KeyboardAndMouse::*, WindowsAndMessaging::*},
};

// Unassigned, like the mask for a Win tap in override_keys. Never synthesize
// Alt, Tab, printable characters or pointer input to acquire focus.
const SIGNAL: u32 = 0xe8;
const ID: i32 = 0x4480;

struct Shortcut;
impl Drop for Shortcut {
    fn drop(&mut self) {
        unsafe {
            let _ = UnregisterHotKey(None, ID);
        }
    }
}

fn modifiers(down: impl Fn(VIRTUAL_KEY) -> bool) -> Option<HOT_KEY_MODIFIERS> {
    if !down(VK_MENU) || down(VK_CONTROL) || down(VK_LWIN) || down(VK_RWIN) {
        return None;
    }
    Some(if down(VK_SHIFT) {
        MOD_ALT | MOD_SHIFT
    } else {
        MOD_ALT
    })
}

fn held() -> Option<HOT_KEY_MODIFIERS> {
    modifiers(|key| unsafe { GetAsyncKeyState(key.0 as i32) < 0 })
}

fn signal(flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: VIRTUAL_KEY(SIGNAL as u16),
                dwFlags: flags,
                ..Default::default()
            },
        },
    }
}

fn matches(msg: &MSG, mods: HOT_KEY_MODIFIERS) -> bool {
    msg.message == WM_HOTKEY
        && msg.hwnd.is_invalid()
        && msg.wParam.0 == ID as usize
        && msg.lParam.0 as u32 == (SIGNAL << 16 | mods.0)
}

pub(super) fn request(panel: HWND, original: HWND, current: impl Fn() -> bool) {
    if original.is_invalid() || panel.is_invalid() || panel == original || !current() {
        return;
    }
    let Some(mods) = held() else { return };
    unsafe {
        let valid = || {
            current()
                && IsWindowVisible(panel).as_bool()
                && GetForegroundWindow() == original
                && held() == Some(mods)
        };
        let mut msg = MSG::default();
        let _ = PeekMessageW(&mut msg, None, 0, 0, PM_NOREMOVE);
        if !valid() || RegisterHotKey(None, ID, mods, SIGNAL).is_err() {
            return;
        }
        let _shortcut = Shortcut;
        if !valid() {
            return;
        }
        let events = [signal(KEYBD_EVENT_FLAGS(0)), signal(KEYEVENTF_KEYUP)];
        match SendInput(&events, size_of::<INPUT>() as i32) {
            2 => {}
            1 => {
                let _ = SendInput(&events[1..], size_of::<INPUT>() as i32);
                return;
            }
            _ => return,
        }
        let start = Instant::now();
        while start.elapsed() < Duration::from_millis(55) && valid() {
            if PeekMessageW(&mut msg, None, WM_HOTKEY, WM_HOTKEY, PM_REMOVE).as_bool() {
                if matches(&msg, mods) && valid() {
                    let _ = SetForegroundWindow(panel);
                }
                return;
            }
            std::thread::sleep(Duration::from_millis(1));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows::Win32::Foundation::{LPARAM, WPARAM};

    #[test]
    fn requires_physical_alt_and_leaves_system_chords_alone() {
        let keys = |keys: &[VIRTUAL_KEY]| modifiers(|k| keys.contains(&k));
        assert_eq!(keys(&[]), None);
        assert_eq!(keys(&[VK_SHIFT]), None);
        assert_eq!(keys(&[VK_MENU]), Some(MOD_ALT));
        assert_eq!(keys(&[VK_MENU, VK_SHIFT]), Some(MOD_ALT | MOD_SHIFT));
        for other in [VK_LWIN, VK_RWIN, VK_CONTROL] {
            assert_eq!(keys(&[VK_MENU, other]), None);
        }
    }

    #[test]
    fn only_the_matching_private_shortcut_allows_activation() {
        let mut msg = MSG {
            message: WM_HOTKEY,
            wParam: WPARAM(ID as usize),
            lParam: LPARAM(((SIGNAL << 16) | MOD_ALT.0) as isize),
            ..Default::default()
        };
        assert!(matches(&msg, MOD_ALT));
        assert!(!matches(&msg, MOD_ALT | MOD_SHIFT));
        msg.lParam = LPARAM(((VK_TAB.0 as u32) << 16 | MOD_ALT.0) as isize);
        assert!(!matches(&msg, MOD_ALT));
        msg.lParam = LPARAM(((SIGNAL << 16) | MOD_ALT.0) as isize);
        msg.wParam = WPARAM(42);
        assert!(!matches(&msg, MOD_ALT));
    }
}
