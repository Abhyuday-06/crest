//! Only this WebView's focused switcher sees Alt edits. Keep text out of the
//! system-wide gesture hook, the background worker, and their pending queues.
use webview2_com::{
    AcceleratorKeyPressedEventHandler,
    Microsoft::Web::WebView2::Win32::{ICoreWebView2Controller, COREWEBVIEW2_PHYSICAL_KEY_STATUS},
};
use windows::Win32::UI::Input::KeyboardAndMouse::*;

fn shortcut(key: u32, state: &[u8; 256], status: &COREWEBVIEW2_PHYSICAL_KEY_STATUS) -> bool {
    let down = |vk: VIRTUAL_KEY| state[vk.0 as usize] & 0x80 != 0;
    !status.IsKeyReleased.as_bool()
        && (status.IsMenuKeyDown.as_bool() || down(VK_MENU))
        && !down(VK_CONTROL)
        && !down(VK_LWIN)
        && !down(VK_RWIN)
        // Keep Tab with the gesture hook. Leave function keys, dead keys,
        // IME processing and system actions such as Alt+F4 alone.
        && matches!(key, 0x08 | 0x0d | 0x1b | 0x20 | 0x25..=0x28 | 0x30..=0x39 |
            0x41..=0x5a | 0x60..=0x6f | 0xba..=0xc0 | 0xdb..=0xdf | 0xe2)
}

fn edit_key(key: u32, scan: u32, mut state: [u8; 256]) -> Option<String> {
    let command = match key {
        0x08 => "Backspace",
        0x0d => "Enter",
        0x1b => "Escape",
        0x20 => " ",
        0x25 => "ArrowLeft",
        0x26 => "ArrowUp",
        0x27 => "ArrowRight",
        0x28 => "ArrowDown",
        _ => {
            // Translate as plain typing in this window's keyboard layout.
            // Keep Shift and Caps Lock, and leave the OS dead-key state intact.
            for vk in [VK_MENU, VK_LMENU, VK_RMENU] {
                state[vk.0 as usize] = 0;
            }
            let mut units = [0u16; 8];
            let n = unsafe {
                ToUnicodeEx(key, scan, &state, &mut units, 4, Some(GetKeyboardLayout(0)))
            };
            if n <= 0 {
                return None;
            }
            let text = String::from_utf16(units.get(..n as usize)?).ok()?;
            return (text.chars().count() == 1 && !text.chars().any(char::is_control))
                .then_some(text);
        }
    };
    Some(command.into())
}

pub(super) fn install(
    controller: &ICoreWebView2Controller,
    focused_switch: impl Fn() -> bool + 'static,
    apply: impl Fn(String) + 'static,
) -> windows::core::Result<()> {
    // WebView2 can consume Alt+letter as an accelerator before DOM keydown.
    // Complete the synchronous browser event before sending an edit to React.
    let handler = AcceleratorKeyPressedEventHandler::create(Box::new(move |_, args| unsafe {
        let Some(args) = args else { return Ok(()) };
        if !focused_switch() {
            return Ok(());
        }
        let mut key = 0;
        let mut status = COREWEBVIEW2_PHYSICAL_KEY_STATUS::default();
        args.VirtualKey(&mut key)?;
        args.PhysicalKeyStatus(&mut status)?;
        let mut state = [0; 256];
        if GetKeyboardState(&mut state).is_ok() && shortcut(key, &state, &status) {
            if let Some(edit) = edit_key(key, status.ScanCode, state) {
                args.SetHandled(true)?;
                apply(edit);
            }
        }
        Ok(())
    }));
    let mut token = 0;
    unsafe { controller.add_AcceleratorKeyPressed(&handler, &mut token) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_alt_edits_on_key_down_and_no_system_or_altgr_shortcuts() {
        let mut state = [0; 256];
        let mut event = COREWEBVIEW2_PHYSICAL_KEY_STATUS::default();
        assert!(!shortcut(0x41, &state, &event));
        event.IsMenuKeyDown = true.into();
        for key in [0x41, 0x5a, 0x30, 8, 13, 27, 32, 37, 40, 0xbe] {
            assert!(shortcut(key, &state, &event));
        }
        for key in [9, 0x12, 0xa4, 0x73, 0xe5, 0x2c] {
            assert!(!shortcut(key, &state, &event));
        }
        for key in [VK_CONTROL, VK_LWIN, VK_RWIN] {
            state[key.0 as usize] = 0x80;
            assert!(!shortcut(0x41, &state, &event));
            state[key.0 as usize] = 0;
        }
        event.IsKeyReleased = true.into();
        assert!(!shortcut(0x41, &state, &event));
    }

    #[test]
    fn held_alt_allows_repeat_and_normal_navigation() {
        let mut state = [0; 256];
        state[VK_MENU.0 as usize] = 0x80;
        let mut event = COREWEBVIEW2_PHYSICAL_KEY_STATUS::default();
        event.WasKeyDown = true.into();
        assert!(shortcut(8, &state, &event));
        for (key, name) in [
            (8, "Backspace"),
            (0x27, "ArrowRight"),
            (27, "Escape"),
            (13, "Enter"),
            (32, " "),
        ] {
            assert_eq!(edit_key(key, 0, state).as_deref(), Some(name));
        }
    }
}
