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
