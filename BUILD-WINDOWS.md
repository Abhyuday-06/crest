# Build and run Crest on Windows

This is a local, unsigned desktop build from [the Abhyuday-06 fork](https://github.com/Abhyuday-06/crest). The app, its icon and the main executable still use the Crest name. Keep the GPL and the bundled notices with it. Optional licensed features retain their original terms. Nothing here uploads packages or signs a release.

## Run the local copy

1. Close any other copy of Crest before testing taskbar features. Running competing taskbar managers can leave Explorer in the wrong state.
2. In the project folder, open `dist-windows`. Keep `crest.exe`, `crest-notify.exe`, `LICENSE` and `licenses` together. Start `crest.exe` without elevation. A normal launch creates this fork's own profile. It can display the notch, register the usual Crest shortcuts and apply saved preferences. To test rendering without doing that, run the hidden check below.
3. For a portable copy, extract the whole ZIP to a separate writable folder before launching. Keep `Crest.portable` beside the executable. Notes, settings, local events and caches then live under `data`. Credentials stay in Windows Credential Manager and are shared between copies of this fork on the same Windows account. A read-only portable folder falls back to the normal fork profile.
4. For installation, use the per-user setup file only after reviewing its origin and closing other copies. The installer identity is **Crest (Abhyuday-06)**. Do not disable Windows protections to run an unsigned file. Uninstall through Windows Settings → Apps → Installed apps. Restore the desktop first.

The app ID is `io.github.abhyuday06.crest`. Check the fork URL and Git base revision in Settings. The revision identifies HEAD, so local uncommitted changes require the package checksum to identify the build. App data is separate from official Crest under the new ID in the Windows local and roaming app-data folders. The credential prefix is `Crest-Abhyuday06/`. This build does not import official credentials, enable login startup on first launch, report usage to upstream or download upstream updates.

### Verify the staged files

From the project root run `.\scripts\verify-windows.ps1` in PowerShell. This is read-only. It compares the SHA-256 list to the staged packages, checks the ZIP layout and compares the bundled executables and license files with the staged copies. Use `-Architecture arm64` after a native ARM64 build. Checksums detect changes relative to your local manifest. They do not authenticate an unsigned publisher.

### Hidden WebView2 rendering check

Open PowerShell at the project root. This command launches the built executable, creates a fresh temporary profile and displays no tray, taskbar or settings window. Exit code 0 means the unified pill rendered within five CSS pixels of the horizontal centre. Exit code 3 means it timed out. Code 4 means the layout check failed. Code 5 means the temporary profile could not be removed. Code 6 means the renderer host could not be started or its test arguments were invalid. The supervisor waits for the WebView host to exit before removing its own test directory.

```powershell
$p = Start-Process -FilePath .\dist-windows\crest.exe -ArgumentList '--self-test' -WindowStyle Hidden -Wait -PassThru
$p.ExitCode
Get-FileHash .\dist-windows\crest.exe -Algorithm SHA256
Get-Content .\dist-windows\SHA256SUMS.txt
```

To exercise the dashboard ten times per run in the hidden window and sample process resources, run `.\scripts\measure-windows.ps1 -Runs 3`. For a single pass without a sampler, add the second argument `--cycles` after `--self-test`. See the [acceptance checklist](docs/acceptance.md) for the limits of this measurement.

## Set up the floating Liquid Glass dock

Close this instance of Crest first. In PowerShell from the project folder, run the following command once.

```powershell
Start-Process -FilePath .\dist-windows\crest.exe -ArgumentList '--frosted-dock'
```

This configures the current Crest profile. The top capsule shows the time and battery percentage on machines that report a battery. It uses live Liquid Glass, a frosted panel and a Liquid Glass + tool strip. Windows accessibility preferences, energy saver, fullscreen apps and unavailable capture can cause a solid fallback. The setting uses Crest's existing local screen capture for the glass. No frames are saved by the preset.

The bottom taskbar replaces the Windows bar while Crest runs. Move the pointer to the bottom edge to reveal it. Open menus stay up while in use. Alt+Tab is enabled and the Code scratchpad is available. Ordinary launches use your saved settings. A first run saves the affected settings in the profile. To restore them, quit Crest and launch it with `--restore-dock` in place of `--frosted-dock`. New edits to those specific settings will be replaced by the backup. Neither command runs through another open instance. Recovery takes precedence.

An explicit setup or restore launch writes a small `dock-result.txt` in the local Crest data folder with the process ID, save status and three render checks. The checks report whether the clock, battery and closed glass appeared during startup. They do not contain screen content or readings.

When Windows blocks scanning, open the Wi-Fi panel and use **Show nearby networks · Windows**. The panel also offers a link to Location settings. Windows decides whether it can share nearby networks with desktop apps. After granting access you can retry with Refresh. See [Microsoft's Wi-Fi location guidance](https://learn.microsoft.com/en-us/windows/win32/nativewifi/wi-fi-access-location-changes).

## Connect Gmail

For a sign-in-only release, run `.\scripts\build-windows.ps1 -GoogleDesktopJson 'C:\private\crest-desktop.json'` in the build shell. See the [publisher steps](docs/integrations.md#one-time-setup-for-the-publisher). Without a bundled client, **Gmail → Publisher setup** accepts a local import. No Google setup is required to compile or use the rest of Crest.

## Connect Microsoft To Do

For optional two-way sync, run `.\scripts\setup-todo.ps1` once from this checkout under your Windows account. Open **To-dos → Microsoft To Do** in Crest to sign in and select lists. [Setup and sync behavior](docs/integrations.md#microsoft-to-do-on-windows) also covers portable copies and disconnection.

## Choose features independently

- Under **Settings → Taskbar**, enable the Crest taskbar and **Unified bar**. Start opens Crest search. Shift-click Start opens Windows Start. Choose top or bottom in the bar's appearance settings. The centred layout uses a full-width arrangement for capsule or tile selections. Turn off Unified bar to return to the original layout. Hiding the Windows taskbar is a separate opt-in.
- Hover or focus the pill to see the week, calendar editor, media, timers, tasks, notifications and Shelf. Pin to keep the panel open. Escape closes it. Click-only mode removes hover activation. Use a copy of a file to test dropping on the pill and dragging back out of Shelf.
- In **Settings → Window**, record shortcuts for search and window switching. Use combinations free on that machine. The optional Win tap and Alt+Tab hooks in Taskbar are experimental. They rest in gaming and full-screen mode. The original Windows keys feature for the bar is separate and can involve an Explorer restart. Leave it off during initial tests. Win chords and native switching still need testing on a disposable desktop.
- Try `18% of 240`, `timer 10 min`, `focus 25` or `Gym Fri 7am`. Review the selected action before pressing Enter. The calculator copies the number. The timer uses Crest's shared countdown, so starting a new one replaces the current session. The event command opens a form. Select a destination before saving. Local events support edit, delete and undo. The English quick parser understands today, tomorrow and weekdays with a clock time. Use the date fields for other dates and overnight ranges.
- Under **Themes**, enable **Follow wallpaper** and choose light, dark or system, strength and optional accent. Freeze keeps the last sampled colour. Turn following off to restore the saved theme. The bar becomes opaque while following so glass does not change its background. The picture is sampled locally. No screen capture or image upload is needed.
- Open **Taskbar → Widgets** to filter by label and category. Pin a result to a side or remove it. Use **Items** for drag and keyboard reordering. A shared widget can show one selected version at a time. Display 1 is the main bar. Displays 2–8 are secondary bar slots, so verify them again after changing the monitor arrangement. The base app still restricts many widgets to the main bar. See [widget coverage](docs/parity.md) and [optional accounts](docs/integrations.md).

## Restore Windows

Use **Restore Windows desktop** in the tray to shut down the fork and disarm its bar and key takeover at next startup. Alternatively run the following command from the project root. For a portable or installed copy, adjust the path to the executable you launched.

```powershell
Start-Process -FilePath .\dist-windows\crest.exe -ArgumentList '--safe-mode' -Wait
```

A running instance receives the request and exits through normal cleanup. A cold launch uses the existing recovery records, writes a safe-mode marker and exits. On the next normal launch check that takeover is off. The command does not erase your notes. Disable **Start with Windows** separately if you had opted in.

If the shell does not return, use Ctrl+Shift+Esc to open Task Manager. End only this fork if it is unresponsive. Allow its guard to run. Run the same recovery command using Task Manager's Run new task. If Explorer is missing, run `explorer.exe`. Otherwise restart **Windows Explorer** from Task Manager. Check the previous auto-hide preference in Personalization → Taskbar. If Windows still holds the old shortcut assignments, sign out and back in. Avoid registry edits. Live crash, installer and uninstall recovery are pending checks in a disposable account.

## Rebuild

Use `-Candidate` with both build and verify scripts to stage in `.codex\candidate` while your existing `dist-windows` copy is running. Keep the releases separate until verification completes.

Use Windows 11, the Evergreen WebView2 runtime, Git, Node.js 24 or a compatible release, npm, Rust MSVC 1.95 or newer, Visual Studio C++ desktop tools and a Windows 11 SDK with headers, import libraries and the resource compiler. Use developer PowerShell. Both x64 and native ARM64 MSVC targets are accepted. Only x64 was targeted here. Leave enough disk space for Cargo's debug and release trees. The first build and the link can take a long time.

```powershell
git status --short --branch
node --version
rustc -vV
.\scripts\build-windows.ps1
```

On this workstation the default Rust target and system SDK were insufficient. The local build used Rust 1.96.0 MSVC, Node 26.8.1, VS 2019 C++ tools and project-local Microsoft Windows SDK NuGet packages 10.0.26100.7175. The following setup applies only to the current shell here. It is not needed on a standard configured developer machine.

```powershell
. .\.codex\env.ps1
.\scripts\build-windows.ps1
```

The script stops on errors, validates PE architecture, runs the hidden test, verifies the ZIP's two executable hashes and creates SHA-256 checksums. `-SkipInstaller` omits NSIS. `-StageOnly` is for a just-built and tested release. It does not recompile. The default build runs the equivalent of the following commands. Tauri's pre-build hook runs the web build.

```powershell
npm ci
npm run typecheck
npm test
npm run i18n
npm run build
cargo test --locked --manifest-path src-tauri/Cargo.toml
npx tauri build --no-bundle -- --locked
npx tauri bundle --bundles nsis --config src-tauri/tauri.installer.json
```

For browser-only previews, use `npm run dev -- --host 127.0.0.1` and open `http://127.0.0.1:1420/taskbar.html?unified`, add `&top` for the other edge, or open `/desktop.html`. The development bar uses sample media and device data. Use a disposable VM for ordinary native development with `npm run tauri dev`. Check [progress](docs/progress.md) for exact results and outstanding acceptance tests.
