# Crest for Windows · coverage and verification

Reference [Oriel public examples](https://tryoriel.app/), checked against the supplied 26 December inventory. This is an independent Crest implementation. Where only a label or a preview was available, the behavior below is Crest's interpretation. No provider connection or hardware result is implied by a label.

## Behavior

Paths are relative to `src/features` and `src-tauri/src` unless qualified. See [Windows checks](acceptance.md), [integration setup](integrations.md), [run and rollback](../BUILD-WINDOWS.md) and [the build log](progress.md).

|Area and existing source|Change|Evidence and remaining work|
|---|---|---|
|Checkout, licenses, updater, count, profile|Same name, icon and executable. Separate ID, banner/OSD recovery paths, URI, credential prefix, notification pipe, HKCU startup and installer. No upstream update or daily count in the fork. About links the fork and HEAD.|Inspected config, capability lists and generated NSIS. Existing profile migration deliberately skipped. Test side-by-side installation in a VM. The disabled optional Claude and Cursor sign-in discovery paths cannot be used in this build.|
|Recovery in taskbar/explorer.rs, bar.rs, keys.rs, startup.rs|Separate Hide Windows taskbar, conflict check, guard, Restore Windows desktop, cold and second-instance `--safe-mode`, next-start disarm in settings/store, uninstall hooks.|Marker unit test and existing shell state tests. Explorer restart, kill, failed activation, registry restoration, guards, per-user startup and uninstall need live acceptance. Detection covers another Crest path at activation. Other vendors and future launches are not globally locked out.|
|TaskbarWindow, fit.ts, useAppFit, original layouts|Optional Unified bar puts Start and apps left, activity in the centre, status and saved widgets either side, budgets each side separately and reuses overflow. Suppresses the standalone notch while on.|Balance fixture and hidden WebView2 test. Browser bottom 1366×768 and top 1920×1080. Capsule and tiles use a full-width shape in unified mode. Original shapes remain available. Mixed DPI, secondary bars, full-screen and auto-hide need live checks.|
|Bar feed, timer, media, calendar and notices|Unified.tsx and unified.ts select a finished timer, drop, allowed notice, reminder, device, running timer, media or clock in order. An active lower priority returns when higher priorities clear. Four recent cards can queue for 25 seconds. Device feedback lasts 4.5 seconds and drop confirmation 2.3 seconds.|Priority and burst tests. No permanent history of missed transients. An expired transient can be skipped behind a higher priority. Finished timers need dismissal. Check live media, lyrics, overlaps and focus suppression.|
|Dashboard, original panels and Shelf|Hover, focus, pin, click-only, touch click, Escape, 340 ms leave grace, week, event editor, controls, tools, copy and file-drop route. Existing Shelf handles drag-out. Presentation masking and the existing privacy control are retained. Windows-supplied battery only. Card time is shown as hide time.|Browser input and long-title checks, hidden DOM cycling. No reliable OTP expiry source was added. Check presentation, real drag and clipboard behavior, Narrator, reduced motion, high contrast and battery access in the VM.|
|Status in QuickPanel, Windows toggles|Reuses network, Bluetooth, volume, audio route, brightness, saver, microphone, night light and tray functions. Adds lock and screenshot actions.|Source and build checks. Actual device support, denied access and labelled settings fallbacks need live checks.|
|Wallpaper service, themes, BarGlass|Per-window color from IDesktopWallpaper, solid fallback, downsampling and native cache. Debounced changes reject stale replies. Controls include freeze, strength, manual accent, light/dark/system choice and reset. Bar forces an opaque surface while following.|Palette tests for dark, light and saturated seeds. Check slideshows, span crop, external changes, two displays, effective control contrast and glass restoration on real Windows. Surface token tests alone do not cover the final pixels everywhere.|
|SearchPanel and search modules|Standalone desktop.html and shared command previews. Local initials and typo ranking. Indexed files, apps, recents, windows, tools and allowlisted Windows pages. Typing alone does not invoke an AI endpoint. Shift-click Start requests native Start.|Offline unit tests and browser previews. 43.2, 600 seconds, 25 minutes and Friday 07:00 tested. One focus countdown observed. Native app activation, permission-aware recents, copy and faster repeated Enter need a VM.|
|Switcher, tasks.rs, preview.rs|desktop.rs enumerates listable windows in Z order with foreground first. Checks PID and window eligibility again. DWM slots, fallback, filtering, arrows, click, reverse cycling, release and cancellation in desktop/main.tsx.|Rapid taps can activate the next eligible window directly. Held cycling retains preview slots. An icon cache is capped at 96 paths. If the previous app keeps the foreground, a held gesture can request it once via a temporary [Windows hotkey](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-registerhotkey) for the [unassigned key 0xE8](https://learn.microsoft.com/en-us/windows/win32/inputdev/virtual-key-codes). No Alt or Tab is synthesized. The panel checks actual foreground ownership after WebView2 blur. If Windows still denies focus, Tab cycling and Alt release remain available. The switcher uses [WebView2 keyboard accelerators](https://learn.microsoft.com/en-us/microsoft-edge/webview2/reference/win32/icorewebview2controller#add_acceleratorkeypressed) and a DOM fallback for focused Alt edits. Windows [translates the keys](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-tounicodeex) using the active layout. The global gesture hook never receives search text for filtering. Z order approximates recent use. Test minimized, elevated and protected windows, repeated titles, fast release, close mid-switch, DWM resource disposal and monitor changes.|
|Keyboard in shell.rs, window/store, taskbar/override_keys.rs|Independent shortcut configuration plus experimental opt-in low-level Win tap and Alt+Tab gestures. Hook state is modifiers and actions. Text stays in the focused view. Bar shortcuts and takeovers pause with gaming/full-screen settings.|Win chord and Alt ownership fixtures include late releases and suspension transitions. See [Microsoft reserved shortcuts](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-registerhotkey), [hook timing](https://learn.microsoft.com/en-us/windows/win32/winmsg/lowlevelkeyboardproc) and [input restrictions](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput). Native reliability and conflicts remain unverified.|
|Floating dock and bottom bar|The optional `--frosted-dock` setup applies a top Liquid Glass capsule, clock and charge and edge reveal. `--restore-dock` restores the prior affected settings.|Preset and interaction tests. Live glass falls back when blocked by accessibility, fullscreen or power state.|
|Nearby Wi-Fi|A refused scan clears stale networks. An allowed empty scan checks the WLAN service. The Windows network picker stays accessible independently of the list.|Consent and scan failure tests. Access depends on Windows location policy.|
|Scratchpad|Java and C++ have separate local drafts, four-space indentation, language keywords, strings, comments and numbers.|Token and round-trip tests. This editor does not execute source code.|
|Calendar/store, local, EventEditor, existing feeds|Local create, edit, delete, undo, English weekday/today/tomorrow parser, time zone preview, overnight dates and all-day controls. Configurable 30-minute lead, snooze, dismiss, join, next change timeout and agenda merge.|Injected India and DST checks plus existing recurrence and timing tests. Browser form opened without a save. Test simultaneous edits, ambiguous times for both endpoints, overnight and sleep in disposable data.|
|Cloud calendars|cloud.rs and calendar/cloud use browser OAuth, PKCE, OS credentials, separate write consent, a calendar per provider, bounded reads and pending creates with retry IDs. Existing ICS and CalDAV remain read-only.|Fixtures only. Connected calendars allow creation. Use provider for remote edit/delete. Test real consent, access denial, dropped responses and clock changes with test accounts before depending on sync.|
|Gallery, widgets, items and tools|catalogue.json, Gallery.tsx, catalogue.ts, model.ts and extra panels add search, categories, variants, placements, visibility and reset. Use Items to reorder with pointer or keyboard.|Catalogue, migration and placement tests. One version per shared item. Eight visibility slots by bar label, with existing secondary-screen limits. Some previews are icons. English catalogue names and some provider responses remain in translated UIs.|
|Sandbox and reports|plugins.rs serves bounded public HTTPS and the dashboard allowlist. reports.rs handles explicit provider refresh and per-currency sales. Reuses OS secret storage and kept credentials out of URLs.|JSON, XML, deny, paging, integer, currency, refund and missing-field fixtures. Connected results, quota headers and individual provider availability remain unverified. Explicit requests can finish after closing a panel.|
|Packaging and resources|scripts/build-windows.ps1 stages a checked PE pair, notices, portable ZIP, optional fork-specific current-user setup and SHA-256 list. Temporary WebView2 profile for hidden tests.|x64 verification in [progress](progress.md). Hidden rendering passed on the staged, ZIP and NSIS payload variants. Unsigned. Native ARM64 is accepted by the script but unbuilt. No publication, desktop installation, live idle baseline or claim of complete parity.|

## Widget matrix

[Machine-readable inventory](../src/features/taskbar/catalogue.json) · [inventory tests](../src/features/taskbar/catalogue.test.ts)

**Live** means a local action, existing data path or device integration is wired. Hardware availability varies. **Configured-but-untested** means implementation and setup exist and the service has not been verified with a real account, location or endpoint. No keys were configured here. **Partial** describes a narrower interpretation. **Dashboard-only** opens a fixed HTTPS page with no embedded data. **Blocked** would mean no route at all. Shared variants are counted as inventory entries.

Every row passed the catalogue structure and normalization check. That check does not exercise the underlying provider. Source codes in the tables refer to the following files. The last column records the specific interpretation, test or check still needed. For service semantics and limitations, see [setup](integrations.md).

- **Bar** uses taskbar/window/Widget.tsx, taskbar/feed.tsx and the part's existing detail tool. **Sys** uses window/SysItems.tsx. **Tool** uses window/ToolPanel.tsx. **Quick** uses window/QuickPanel.tsx and Windows actions.
- **Extra** uses window/Extra.tsx. **Report** uses window/Report.tsx, reports.ts and native reports.rs. **Usage** reads the existing AI usage store through a distinct Extra panel. **Public** uses the bounded public fetcher in plugins.rs.
- **Link** uses Gallery.tsx and the fixed widget_dashboard destinations in plugins.rs. No external action was taken to check a private dashboard.

### Totals

|Category|Entries|Live|Configured-but-untested|Partial|Dashboard-only|Blocked|
|---|---:|---:|---:|---:|---:|---:|
|Finance|15|0|12|1|2|0|
|Developer|9|0|8|0|1|0|
|AI|11|0|5|0|6|0|
|Analytics|4|0|3|0|1|0|
|Social|4|0|4|0|0|0|
|Productivity|16|12|1|2|1|0|
|System|30|27|0|3|0|0|
|Clocks|4|3|0|1|0|0|
|Weather|8|0|7|1|0|0|
|Apps and files|7|6|0|1|0|0|
|Stocks and crypto|3|0|3|0|0|0|
|Online and mail|4|2|2|0|0|0|
|Total|115|50|45|9|11|0|

### Finance

|Entry|Stable ID|Source and item|Status|Interpretation and verification|
|---|---|---|---|---|
|Polar|`polar`|Report · `tool:extra_polar`|configured-but-untested|Net by currency. Compare with sandbox orders.|
|Polar chart|`polar-chart`|Report · `tool:extra_polar-chart`|configured-but-untested|Daily net series by currency, UTC. Verify refunds.|
|Stripe|`stripe`|Report · `tool:extra_stripe`|configured-but-untested|Net by currency. Compare with sandbox orders.|
|Stripe chart|`stripe-chart`|Report · `tool:extra_stripe-chart`|configured-but-untested|Daily net series by currency, UTC. Verify refunds.|
|Total revenue|`total-revenue`|Report · `tool:extra_total-revenue`|partial|Select one source. Cross-store totals need verified overlap rules.|
|Lemon Squeezy|`lemon-squeezy`|Report · `tool:extra_lemon-squeezy`|configured-but-untested|Net by currency. Compare with sandbox orders.|
|Lemon Squeezy chart|`lemon-squeezy-chart`|Report · `tool:extra_lemon-squeezy-chart`|configured-but-untested|Daily net series by currency, UTC. Verify refunds.|
|Paddle|`paddle`|Report · `tool:extra_paddle`|configured-but-untested|Net by currency. Compare with sandbox orders.|
|Paddle chart|`paddle-chart`|Report · `tool:extra_paddle-chart`|configured-but-untested|Daily net series by currency, UTC. Verify refunds.|
|Gumroad|`gumroad`|Link · [open](https://gumroad.com/dashboard)|dashboard-only|Validate sale currency, partial refund fields and pagination before adding data.|
|Gumroad chart|`gumroad-chart`|Link · [open](https://gumroad.com/dashboard)|dashboard-only|Needs reconciled Gumroad daily totals.|
|Dodo Payments|`dodo-payments`|Report · `tool:extra_dodo-payments`|configured-but-untested|Net by currency. Compare with sandbox orders.|
|Dodo Payments chart|`dodo-payments-chart`|Report · `tool:extra_dodo-payments-chart`|configured-but-untested|Daily net series by currency, UTC. Verify refunds.|
|Shopify|`shopify`|Report · `tool:extra_shopify`|configured-but-untested|Net by currency. Compare with sandbox orders.|
|Shopify chart|`shopify-chart`|Report · `tool:extra_shopify-chart`|configured-but-untested|Daily net series by currency, UTC. Verify refunds.|

### Developer

|Entry|Stable ID|Source and item|Status|Interpretation and verification|
|---|---|---|---|---|
|GitHub|`github`|Bar · `github / overview`|configured-but-untested|Existing account overview. Check disconnected and expired token states.|
|GitHub inbox|`github-inbox`|Report · `tool:extra_github-inbox`|configured-but-untested|Unread count, capped at 100+. Test limited access.|
|GitHub activity|`github-activity`|Bar · `github / today`|configured-but-untested|Today's activity in the existing GitHub tool.|
|Custom API|`custom-api`|Public · `tool:extra_custom-api`|configured-but-untested|Scalar selector. Synthetic rejection and zero tests.|
|API health|`api-health`|Public · `tool:extra_api-health`|configured-but-untested|Manual GET status. Timeout, denial and redirect handling.|
|Resend|`resend`|Link · [open](https://resend.com/emails)|dashboard-only|Wait for scoped statistics access. [Sending or full access](https://resend.com/docs/dashboard/api-keys/permissions) does not fit.|
|Linear|`linear`|Report · `tool:extra_linear`|configured-but-untested|Assigned open issue count, capped at 50+.|
|Supabase|`supabase`|Report · `tool:extra_supabase`|configured-but-untested|Projects count only. Redaction fixture.|
|LeetCode|`leetcode`|Bar · `leetcode`|configured-but-untested|Existing profile tool. Check names and missing profile.|

### AI

|Entry|Stable ID|Source and item|Status|Interpretation and verification|
|---|---|---|---|---|
|AI limits|`ai-limits`|Bar · `rings`|configured-but-untested|Configured providers with quota windows, excluding failures.|
|Claude plan usage|`claude-plan-usage`|Link · [open](https://claude.ai/settings/usage)|dashboard-only|Needs a supported individual quota interface. Login discovery disabled.|
|Claude Code session|`claude-code-session`|Link · [open](https://claude.ai/settings/usage)|dashboard-only|No session import. Verify an opt-in public session stats interface.|
|Codex usage|`codex-usage`|Usage · `tool:extra_codex-usage`|configured-but-untested|Local limit records. Check absent or stale data.|
|DeepSeek balance|`deepseek-balance`|Usage · `tool:extra_deepseek-balance`|configured-but-untested|Existing balance service. Verify currency and invalid keys.|
|Gemini|`gemini`|Usage · `tool:extra_gemini`|configured-but-untested|Existing optional CLI usage. Check unavailable command.|
|Grok|`grok`|Link · [open](https://console.x.ai)|dashboard-only|Needs supported plan quota access for the chosen account type.|
|GLM|`glm`|Usage · `tool:extra_glm`|configured-but-untested|Z.ai quota windows. Check resets.|
|OpenCode usage|`opencode-usage`|Link · [open](https://opencode.ai/auth)|dashboard-only|Next validate a restricted parser for a user-exported [CLI stats report](https://opencode.ai/docs/cli/commands/).|
|OpenCode plan usage|`opencode-plan-usage`|Link · [open](https://opencode.ai/auth)|dashboard-only|Confirm a scoped individual plan endpoint separately from local stats.|
|Cursor usage|`cursor-usage`|Link · [open](https://cursor.com/dashboard)|dashboard-only|Use the official dashboard. No local login token extraction.|

### Analytics

|Entry|Stable ID|Source and item|Status|Interpretation and verification|
|---|---|---|---|---|
|Dub|`dub`|Report · `tool:extra_dub`|configured-but-untested|Workspace clicks in 24 hours. Count fixture.|
|Plausible|`plausible`|Report · `tool:extra_plausible`|configured-but-untested|Visitors today. Confirm site and access.|
|DataFast|`datafast`|Report · `tool:extra_datafast`|configured-but-untested|Visitors in last ten minutes. Reject non-scoped token.|
|Google Search Console|`google-search-console`|Link · [open](https://search.google.com/search-console)|dashboard-only|Needs separate OAuth, site selection and reporting delay checks.|

### Social

|Entry|Stable ID|Source and item|Status|Interpretation and verification|
|---|---|---|---|---|
|YouTube|`youtube`|Report · `tool:extra_youtube`|configured-but-untested|Rounded channel subscribers. Private count fixture.|
|X|`x`|Report · `tool:extra_x`|configured-but-untested|Followers by public username. Restricted handle test.|
|Instagram|`instagram`|Report · `tool:extra_instagram`|configured-but-untested|Professional account followers. Response fixture.|
|TikTok|`tiktok`|Report · `tool:extra_tiktok`|configured-but-untested|Authorized follower count. Response fixture.|

### Productivity

|Entry|Stable ID|Source and item|Status|Interpretation and verification|
|---|---|---|---|---|
|Stopwatch|`stopwatch`|Bar · `stopwatch`|live|Crest stopwatch. Verify lap and resume.|
|Countdown|`countdown`|Bar · `timer / countdown`|live|Same countdown as Timer. Check paused state.|
|Breaks|`breaks`|Extra · `tool:extra_breaks`|live|5, 10 or 15 minute break preset. Shares one timer.|
|Currency|`currency`|Bar · `currency`|configured-but-untested|Converter rates. Check stale and offline.|
|Units|`units`|Tool · `tool:convert`|live|Existing converter tool.|
|Colour picker|`colour-picker`|Tool · `tool:colour`|live|Native picker. Verify cancellation.|
|To do|`to-do`|Bar · `todo`|live|First outstanding task.|
|Next event|`next-event`|Bar · `calendar`|live|Next item within configured horizon.|
|Day timeline|`day-timeline`|Bar · `timeline / fullday`|live|Full-day view. Check overlaps.|
|Screen time|`screen-time`|Bar · `screentime / hourly`|live|Hourly breakdown. Requires tracking to be enabled.|
|Pomodoro|`pomodoro`|Bar · `timer / ring`|partial|Focus ring and shared focus rounds. No separate cycle scheduler.|
|Timer|`timer`|Bar · `timer / countdown`|live|Shared live countdown. Browser focus test.|
|To-dos|`to-dos`|Tool · `tool:todos`|live|Local projects and optional [Microsoft To Do sync](integrations.md#microsoft-to-do-on-windows). Tested list import, incremental reads and one task through creation, edit, completion and removal.|
|Notes|`notes`|Bar · `note`|live|Existing note part. Check long edits.|
|Calendar|`calendar`|Bar · `clock / digital`|partial|Clock panel opens agenda. Day editor also available via pill.|
|WhatsApp|`whatsapp`|Link · [open](https://web.whatsapp.com)|dashboard-only|No personal inbox import or private web session access.|

### System

|Entry|Stable ID|Source and item|Status|Interpretation and verification|
|---|---|---|---|---|
|Processor|`processor`|Bar · `readings / line`|live|CPU reading and history. Check sampling.|
|Graphics|`graphics`|Bar · `readings / dials`|live|GPU reading if Windows reports an adapter.|
|Memory|`memory`|Bar · `readings / bars`|live|RAM usage. Check zero or unavailable totals.|
|Network|`network`|Bar · `readings / net`|live|Network throughput. Check idle.|
|Battery|`battery`|Bar · `battery / classic`|live|Classic battery view. Check non-battery systems.|
|Uptime|`uptime`|Extra · `tool:extra_uptime`|live|System uptime. Check sleep behavior.|
|Keep awake|`keep-awake`|Bar · `keepawake / left`|live|Remaining time. Verify release on exit.|
|Connection|`connection`|Quick · `status`|partial|Status group shows connection. No separate connection inspector.|
|Internet address|`internet-address`|Extra · `tool:extra_internet-address`|partial|Local outbound IPv4 only. No external IP discovery.|
|Do not disturb|`do-not-disturb`|Sys · `sys:dnd`|live|Native Windows control. Check policy restrictions.|
|Night light|`night-light`|Quick · `tool:extra_night-light`|live|Quick panel. Check hardware and Settings fallback.|
|Top processor apps|`top-processor-apps`|Bar · `processes / cpu`|live|Top CPU processes.|
|Top memory apps|`top-memory-apps`|Bar · `processes / ram`|live|Top RAM processes.|
|Tray|`tray`|Bar · `tray`|live|Native tray and overflow. Check Explorer restart.|
|Keyboard layout|`keyboard-layout`|Sys · `sys:input`|live|Input switcher.|
|Temperature|`temperature`|Bar · `temps / history`|live|Sensor history. Requires supported hardware.|
|Quick toggles|`quick-toggles`|Quick · `status`|live|Grouped status controls.|
|Brightness|`brightness`|Quick · `tool:extra_brightness`|live|Quick panel. Check external display controls.|
|Light or dark|`light-or-dark`|Sys · `sys:theme`|live|Windows theme switch.|
|Notifications|`notifications`|Sys · `sys:notifications`|live|Notification centre action.|
|Show desktop|`show-desktop`|Sys · `sys:desktop`|live|Native desktop action.|
|On-screen keyboard|`on-screen-keyboard`|Sys · `sys:keyboard`|live|Windows keyboard action.|
|Day progress|`day-progress`|Bar · `progress / day`|live|Calendar day fraction.|
|Month progress|`month-progress`|Bar · `progress / month`|live|Calendar month fraction.|
|Year progress|`year-progress`|Bar · `progress / year`|live|Calendar year fraction.|
|Battery ring|`battery-ring`|Bar · `battery / ring`|live|Radial battery level.|
|Battery core|`battery-core`|Bar · `battery / cells`|partial|Crest cells style approximates the label.|
|Battery dots|`battery-dots`|Bar · `battery / dots`|live|Dotted battery level.|
|Battery gauge|`battery-gauge`|Bar · `battery / gauge`|live|Gauge-style battery.|
|Device batteries|`device-batteries`|Bar · `bluetooth / devices`|live|Bluetooth readings when available. Check missing percentage.|

### Clocks

|Entry|Stable ID|Source and item|Status|Interpretation and verification|
|---|---|---|---|---|
|World clocks|`world-clocks`|Bar · `world / cities`|live|Selected cities.|
|Week and year|`week-and-year`|Extra · `tool:extra_week-and-year`|live|ISO year and week. Year boundary test.|
|World time|`world-time`|Bar · `world / world`|live|World clock view.|
|Seven-day strip|`seven-day-strip`|Bar · `date / week`|partial|Date week variant plus selectable seven days in the dashboard.|

### Weather

|Entry|Stable ID|Source and item|Status|Interpretation and verification|
|---|---|---|---|---|
|Sunrise and sunset|`sunrise-and-sunset`|Bar · `weather / sun`|configured-but-untested|Forecast sun times. Check location.|
|Moon|`moon`|Extra · `tool:extra_moon`|partial|Approximate lunar phase and illumination.|
|Air quality|`air-quality`|Report · `tool:extra_air-quality`|configured-but-untested|Open-Meteo US AQI for configured coordinates.|
|Weather|`weather`|Bar · `weather / temp`|configured-but-untested|Current temperature.|
|Weather details|`weather-details`|Bar · `weather / details`|configured-but-untested|Current conditions and daily summary.|
|Forecast|`forecast`|Bar · `weather / forecast`|configured-but-untested|Upcoming days.|
|Weather at a glance|`weather-at-a-glance`|Bar · `clock / weather`|configured-but-untested|Weather in clock.|
|Hourly weather|`hourly-weather`|Bar · `weather / hours`|configured-but-untested|Next hours.|

### Apps and files

|Entry|Stable ID|Source and item|Status|Interpretation and verification|
|---|---|---|---|---|
|Storage|`storage`|Bar · `disk / all`|live|All drives. Verify eject and access restrictions.|
|Recycle Bin|`recycle-bin`|Sys · `sys:recycle`|live|Existing Windows Recycle Bin panel.|
|Screenshot|`screenshot`|Extra · `tool:extra_screenshot`|live|Quick panel → Screenshot prepares the dock and auto-hidden taskbar before opening Snipping Tool. Active Windows shortcut handling also observes Win+Shift+S and Print Screen. Capture privacy still applies.|
|Apps|`apps`|Tool · `tool:launcher`|live|Launcher tool.|
|Recently opened|`recently-opened`|Sys · `sys:recent`|live|Windows recent items subject to settings.|
|Search|`search`|Sys · `sys:searchbox`|live|Search box. Four command previews checked.|
|Commands|`commands`|Extra · `tool:extra_commands`|partial|Typed local previews. No arbitrary command execution.|

### Stocks and crypto

|Entry|Stable ID|Source and item|Status|Interpretation and verification|
|---|---|---|---|---|
|Coin prices|`coin-prices`|Bar · `crypto / coin`|configured-but-untested|Coin quote. Check stale prices.|
|Stock|`stock`|Bar · `crypto / stock`|configured-but-untested|Existing stock quote variant.|
|Watchlist|`watchlist`|Bar · `crypto / portfolio`|configured-but-untested|Portfolio variant. Check empty state.|

### Online and mail

|Entry|Stable ID|Source and item|Status|Interpretation and verification|
|---|---|---|---|---|
|Wallpaper|`wallpaper`|Bar · `wallpaper / thumb`|live|Local picture thumbnail and wallpaper tool.|
|Headlines|`headlines`|Public · `tool:extra_headlines`|configured-but-untested|Up to eight RSS or Atom titles. XML fixtures.|
|A line a day|`a-line-a-day`|Extra · `tool:extra_a-line-a-day`|live|Local date-keyed journal with 280-character entries.|
|Gmail|`gmail`|Bar · `gmail`|partially verified|Multiple inboxes connected in the production project. The text reader passed synthetic tests. Check live read-only consent and message display separately for each account. See [publisher instructions](integrations.md#one-time-setup-for-the-publisher).|
