# Windows acceptance checks

Leave the main account alone. Use a disposable Windows 11 VM snapshot or a separate test PC with an empty Crest profile and no personal accounts. Bring a second display and a Bluetooth device for the hardware cases. None of the live tests below is marked passed by the hidden renderer test.

## Local checks without a live desktop takeover

Run from developer PowerShell, after building. The first command validates staged SHA-256 hashes. The second starts three separate hidden test processes. The temporary test profile contains no account or shell setup. Each process opens and closes the real React dashboard ten times inside WebView2. The hidden test's IPC only accepts a renderer result.

```powershell
Get-Content .\dist-windows\SHA256SUMS.txt | ForEach-Object {
    $hash,$name = $_ -split '  ',2
    if ((Get-FileHash -LiteralPath (Join-Path .\dist-windows $name)).Hash -ne $hash) { throw $name }
}
.\scripts\measure-windows.ps1 -Runs 3
```

The timer starts before the click or close call. It stops on observing the new expanded state and, on opening, all seven day buttons. Polling is at 10 ms subject to WebView scheduling. The sample includes application startup and teardown. CPU is the sum of positive changes in process times while observed. Short-lived children and start/end fragments can be missed. Working set can count shared memory twice. Prefer private memory to compare runs. This check cannot establish the time of the first visible frame, animation frame rate, normal idle cost or leakage over long sessions.

## Interactive acceptance in the disposable environment

1. Save a snapshot. Record the account's auto-hide setting, taskbar positions, login items and active shortcuts. Create dummy files and two similarly titled documents in the same application. Use the same displays, power mode and WebView runtime for both builds. Keep the base and fork processes separate.
2. Launch the fork from the complete staged folder. Check About, default-off takeovers and the original notch and layouts. Check that the original Crest data, credentials and startup entry stay unchanged. Confirm the second manager is refused on enabling the bar. Verify each new setting survives restart without enabling other switches.
3. Enable Unified bar. Try each edge, auto-hide, 100/125/150/200% DPI, swapping the primary monitor, disconnect and resume, and a full-screen game. Fill the left group, then the right. Confirm the pill stays centred, overflow is accessible and there is no duplicate notch. Check hover grace, click-only, pinning, keyboard navigation, Escape, Narrator, touch, reduced motion, high contrast and long titles.
4. Try a free search shortcut with the bar off. Enable Win tap separately. Verify Win+E/L/R/D/Tab/number/X, keyboard layout switching, Shift-click native Start, conflict refusal and pause during games. Verify calculator copy, a single 600-second countdown, a single 25-minute focus session, and an editable next-Friday 07:00 appointment. Keep it local. Check no network request follows an unknown query. Disable Windows recents and confirm the launcher follows. Test a file, folder, tool, app and Settings result.
5. Check forward and reverse Alt+Tab with Alt held. Filter duplicate titles, edit, use arrows, release, select by click and Enter. Escape or no matches must preserve the original focus. Close the selected window from elsewhere during switching. Repeat across monitors, minimized windows, private windows and an elevated window. Check fallback labels and that no previews remain after closing.
6. Change the wallpaper inside and outside Crest. Exercise per-monitor pictures, a spanned panorama, slideshow, missing files and solid black, white and bright colors. Change both monitors rapidly. Check text and control contrast against effective pixels. Confirm freeze, manual accent, strength, reset and return to the previous theme. Verify that an idle wallpaper produces no repeated image decoding.
7. Interrupt playing music with a timer, two notices, overlapping reminders, headphones with and without battery data and a file drop. Verify expiry, copy-card hiding, denied access, snooze, dismiss, meeting links, presentation mode and return to the lower priority. Drag a disposable copy out of Shelf and compare the original file hash. Verify each quick control with hardware both available and unavailable.
8. Create, edit, delete and undo local meetings across midnight, DST and a sleep cycle. Cancel and move events after scheduling reminders. Test recurring ICS and CalDAV feeds, conflicting titles and duplicates. For optional cloud checks, use dedicated sandbox calendars with authorization. Exercise OAuth rejection, read-only access, consent upgrade, retries after response loss, offline drafts and disconnect. Never use a personal calendar for fixture tests.
9. Follow the [matrix](parity.md) row by row. Check disconnected, permission denied, rate-limited, offline, empty, stale and success states with fixtures. Check manual refresh sharing and that disabling a provider stops work. Reorder by drag and keyboard, pin on each side, hide per monitor and reset. Check no API key appears in logs, export files or browser history.
10. Disable, quit, restart Explorer and test the tray restoration command. Run `crest.exe --safe-mode` with the app running and again when stopped. Verify the next start leaves takeovers off. Revert to the snapshot and test forced termination and a simulated activation failure. Ensure the guard restores the original shell state. Finally test the per-user setup, startup switch and uninstall from the VM. Verify taskbar, OSD, banners, keys, registration and login entries match the snapshot. See [recovery](../BUILD-WINDOWS.md#restore-windows).

## Comparable measurements

For each build find the main process ID in Task Manager, excluding the small guards. Set `$target` to that numeric ID. Capture five minutes of idle samples after warm-up, then repeat during 100 dashboard and switcher cycles and for a further minute at rest. Do this separately with the stock layout and with comparable feature sets. Use the same script for the original revision and the changed build.

```powershell
.\scripts\measure-windows.ps1 -TargetId $target -Seconds 300 | Export-Csv .\idle.csv -NoTypeInformation
.\scripts\measure-windows.ps1 -TargetId $target -Seconds 180 | Export-Csv .\cycles.csv -NoTypeInformation
```

Compare CPU milliseconds divided by elapsed milliseconds for average cores. Compare median private bytes, steady working set and residual handle counts after cooldown. For visible latency use a local frame trace in the disposable session. Compare median and 95th percentile times from the same input to the first presented frame. Investigate sustained growth before enabling overrides on a daily-use machine. Keep traces private.

## Microsoft To Do on Windows

- From the root, run `node --test scripts/test-todo-graph.mjs` on Windows to check the PowerShell write guard with synthetic responses. It runs without a Microsoft session. The usual `npm test` suite covers merging, conflicts, backups, lost acknowledgements and project isolation.
- Use a personal test account and a disposable list for write tests. Check that a local project with the same name stays separate. On first sync, verify that Crest queues no edits and that old reminders stay quiet.
- Add one test task under a cloud-marked project. Refresh Microsoft To Do and check its title, star, due date and reminder. Edit that task in Microsoft To Do, refresh Crest and confirm the changes. Complete and reopen it. Confirm deletion only for the test task and verify removal on both sides.
- Check that an offline edit survives restart, a concurrent edit is recoverable and refreshing the list twice creates no duplicates. Verify that switching off a list leaves its Microsoft copy intact. Disconnect and check that the remaining projects are local.
- Use synthetic data for screenshots and logs. Keep real names, task content, identifiers and authentication data out of test output.

## Alt+Tab ownership on Windows

- Turn on Crest's optional Alt+Tab switcher. Try tapping, holding, repeating Tab, using Shift for reverse and releasing Alt before Tab. A quick tap should go straight to the other app. When holding, only one switcher should appear.
- Keep Alt held while pressing and releasing Tab at least five times. Try both fast and slow repeats. Check that the panel stays visible even if focus moves between the host and the browser view. Try Shift mid-gesture. Only the final physical Alt release should commit. Repeat from an application that denies foreground activation. Windows should retain any gesture begun with Ctrl+Alt+Tab. Confirm the highlighted app comes forward and accepts input. Repeat with a minimized target and with Alt released while the list is still loading.
- **Keyboard focus and filtering.** Hold Alt and tap Tab. As soon as the search box appears, type part of an app name like `code` without clicking. Check that one character appears per keystroke. Use Backspace and type a window title. Keep Alt down, press Tab to cycle only the matches, then release Alt. Repeat with fast typing and an immediate Alt release. Escape and a query with no matches should restore the original app. On reopening, check for an empty filter. Try the separate Search windows shortcut without holding Alt. Check that shortcuts in other apps are unaffected after closing. If typing needs a click, record that as a focus failure. Verify that the panel still opens, Tab and Shift+Tab cycle, and releasing Alt still switches without typing. Move to another app during activation and confirm the panel never reclaims focus. Repeat a quick tap and a delayed release.
- Press Ctrl+Alt+Tab while the desktop panel is up. If Windows takes over, Crest should close without restoring the previous foreground window. Release the modifiers, dismiss the native surface and try a new Crest gesture.
- Repeat while a shortcut is being recorded, in a game and with the switcher disabled. Confirm Windows remains in control throughout its own gesture. Cancel with Escape, then switch again. Where available, check physical keys and software-remapped keys separately.

## Screenshots on Windows

- With privacy hiding off, enable live glass on both surfaces and auto-hide the taskbar. Choose **Screenshot** from the taskbar quick panel. Check that the panel closes and both Crest surfaces appear in the frozen Snipping Tool image. Cancel and verify glass motion and auto-hide resume. Repeat with one and multiple monitors.
- With Crest’s Windows key or Alt+Tab handling active, repeat with **Win+Shift+S** and **Print Screen**. Confirm one Snipping Tool overlay opens, both surfaces appear in the frozen image, and the taskbar is fully raised. Repeat using Snipping Tool’s New button. If Print Screen is set to clipboard capture, confirm Crest leaves it alone. Test Alt+Print Screen and Win+Print Screen separately. Repeat while **Hide Crest from screen sharing and recordings** is active. In that case, Crest must remain excluded.
- Use a disposable saved screenshot. Open its clipboard preview and cancel **Delete from PC**. Verify the file remains. Replace it before confirming and verify Crest refuses. Retry with a new screenshot and confirm only that file reaches the Recycle Bin. Check that **×** and clearing history leave saved files intact. Unsaved or ambiguous images should have no file action.

## Floating dock order

- Open the dock. Drag a tool past two others. Drop at the line and confirm the selected tool stays active. Check the order after reopening. Keep a disabled tool between the visible ones and verify its saved position. Try a crowded dock, the scrolling edges, both dock locations, Arabic and a named active tool.
- Cancel a drag with Escape or release outside the strip and away from the trash. Neither should change the order. Dropping on the armed trash should still hide the tool. Check that Settings stays fixed.
- Try Shift+drag on the compact clock and battery in both orientations. Normal dragging should move the dock. Confirm that a temporary notice cannot rearrange a covered widget.

## Gmail and idle glass on Windows

- With an inbox connected, choose **Add account**, close the new tab and select **Cancel**. Check the original inbox and unread count, then begin another sign-in. On a PC with Chrome, select **Open in Chrome**. Only the newest window should complete sign-in. Check that a late reply from the first tab cannot change accounts. Canceling, timing out and disabling Gmail must release the sign-in listener. Adding the same account again should explain that it is already connected.

- With music playing and the clock enabled, watch the closed horizontal dock for 18 seconds. Battery percentage, live waveform and date should take turns without moving the clock or song. Check hover, a covering alert, pausing playback, no battery, a pinned date, a charging event, reduced motion and Shift-drag. A new message should add a blue dot without displaying the unread total. Turn **Rotate status** off to restore the static badge and original readings.
- Check that a fresh profile shows the envelope in the expanded dock without a fabricated count or network checks. A publisher build should open straight to **Sign in with Google**. In a build without a client, use **Publisher setup**. Cancel once and try an invalid web client first. Confirm a successful import shows **Sign in with Google**. Never attach the file to a report.
- With consent, sign in to two test accounts. Check Gmail's unread **message** count per Inbox. Switch accounts and compare totals. Verify a new arrival flags the right account, clear the local indicator, and confirm it remains unread in Gmail. Select the message. Check that it opens in the dock and the browser stays closed.
- Select an inbox with messages but nothing unread. Recent should load up to 12 Inbox previews while the badge stays at zero. Switch to Unread and back. Verify an empty inbox shows an empty state and All inboxes includes only unread mail. Switch accounts while loading and confirm no headers cross between them.
- With a preview-only grant, deny **Enable reading** and confirm the inbox still works. Try the wrong account and verify no other grant is replaced. Approve the right inbox. Read the text in the dock and check the unread state in Gmail. Only **Open in Gmail** should open the conversation in that account. Test the Back button and Escape, switching messages during loading, HTML, image-only messages, attachments and oversized mail. No external content should load in the dock.
- Select **Enable auto-read** for one test inbox only. Deny the upgrade and verify the reader still works. Approve it, then open one unread message in a thread with two unread messages. Check the Gmail label, new indicator and badge after confirmation. Keep the second message unread. Repeat with Recent, another inbox, slow or failed loads, a stale poll, locking the PC and a failed update. Check **Retry** and confirm **Auto-read on** disables future changes across restarts.
- Open a sample message containing a labelled link, emoji, an address in parentheses, an image-only link with alternate text and a script URL. Check that the real destination is visible for labelled links. The page must remain idle until a click. Test keyboard activation, long addresses and plain link punctuation. The browser should receive only the chosen web URL. **Open in Gmail** should still open the correct conversation.
- Reconnect one account, then disconnect it during a refresh. Check that other accounts stay usable and removed messages do not return. Check offline, lock, resume and quota errors. Turn Gmail off in Tools and verify polling stops. After the last account disconnects, verify that only a locally imported client offers removal.
- For glass, hold a static background with the panel closed for 20 seconds. Then move a window behind the dock and open the panel. Check that memory trimming stops for input or changing frames and that the glass still updates. Compare the private working sets of the same process group at similar uptime. Separate actual use, terminal sessions and first-run activity from idle samples.
