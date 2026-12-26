# Windows fork log

Started on feature/oriel-parity from origin/main 0b94fbb0075905f772161049fd5a9f8d1f898646. Only the local brief was present. Verified remote HEAD, initialized here, excluded the brief locally, fetched origin, checked for collisions, created main tracking origin/main and switched to feature/oriel-parity. No publication or live desktop changes.

Baseline Windows 11 x64, Node 26.8.1, WebView2 installed. npm ci and npm run typecheck passed. npm reported a critical advisory. cargo test --manifest-path src-tauri/Cargo.toml --locked failed with MSVC 1.88 (dependencies require 1.95). Project-local SDK headers, libraries and resource compiler from Microsoft.Windows.SDK.CPP and .x64 10.0.26100.7175. Local shell setup in ignored .codex/env.ps1. Logs in .codex.

Next task is profile isolation and recovery, then desktop features and package verification.

Baseline npm test passed 1,749 tests. npm run i18n and npm run build passed. Installed Rust 1.96 MSVC in parallel with the existing toolchains. Builds use process-scoped variables. Fork ID, notification pipe, startup, banner and credential markers separated. Removed updater access, daily ping, automatic first-run login and legacy credential migration. Added tray recovery and --safe-mode. Windows hiding is an independent opt-in. Next verify native builds and integrate search, calendar and the bar.

Offline commands, local calendar CRUD, 30-minute lead, snooze, search and switcher connected. node --test src/features/desktop/commands.test.ts passed 4 tests. Pending native validation and isolated keyboard tests. Next implement wallpaper and unified pill.

Wallpaper sampling and contrast-tested theme, balanced fit, dashboard and drop bridge added. node --test src/features/themes/palette.test.ts and node --test src/features/taskbar/unified.test.ts passed. Fixed sample feed fields and Fahrenheit unit after typecheck. Next catalogue and provider work.

First native cargo test --locked --manifest-path src-tauri/Cargo.toml during development passed 834, ignored 31. Added widget inventory, filter and screen preferences, public endpoint restrictions, quick actions and a --self-test branch. Next validate the new tests, translations and rendering.

npm run typecheck, npm run i18n, npm test (1,758 passed) and npm run build passed after fixing icon labels and theme harness. First parallel cargo build --release --locked --manifest-path src-tauri/Cargo.toml --bins had a stale library when self_test was added. npm run tauri dev -- --no-watch --config .codex/test-dev.json -- --locked -- --self-test passed with a fresh WebView2 profile. Browser 1366x768 bottom pill and Gym Fri 7am preview confirmed. Google and Outlook setup and pending creates implemented. Next verify shipping build, browser launcher, installer and release smoke test.

Added report adapters, refund and currency fixtures, calendar sync fixtures, conflict-checked search and switcher alternatives and the recovery marker fixture. Replaced unused C library outputs with desktop rlib. After a stale release compile, restarted npx tauri build --no-bundle -- --locked. npm run typecheck, npm run i18n and npm test passed (1,762 tests), cargo test --manifest-path src-tauri/Cargo.toml --locked -j 3 passed (838, 31 ignored). Browser preview confirmed 1920x1080 top placement and Escape, 1366x768 bottom placement, the long title truncation, all four previews and one live focus countdown. Next stage and verify the unsigned release.

npx tauri build --no-bundle -- --locked passed in 5m16s. .\scripts\build-windows.ps1 -StageOnly passed. The actual staged build returned 0 after 5,588 ms including WebView2 startup, rendering and teardown. Both ZIP members matched. NSIS produced the per-user installer. Static review found that the Run value and installer title differ. Added a path-specific uninstall hook, seven scoped report sources and a plain-text public RSS/Atom reader. Next rerun the checks and rebuild all packages.

Corrected quick-xml name types and used reqwest Url::parse_with_params with the locked features. cargo test --locked --manifest-path src-tauri/Cargo.toml -j 4 passed. npm run tauri dev -- --no-watch --config .codex/test-dev.json -- --locked -- --self-test --cycles passed with 20 state transitions. The local development URL was http://127.0.0.1:1420 and beforeDevCommand was disabled for this check because npm run dev -- --host 127.0.0.1 was already running. Stopped that preview after the test. Added Shopify net payments, focused Alt editing, Windows pages, per-provider usage views, CPU/GPU/RAM selection and a bounded notification queue. Rechecked the gallery, including shared paths. No live accounts.

Patched the Vite dev dependency in the existing 8.3 line following [the advisory](https://github.com/advisories/GHSA-p4f5-76q4-ffq7). npm install --save-dev --package-lock-only --ignore-scripts vite@8.3.7, npm ci and npm audit passed with zero findings. Formatted new frontend files and reran typecheck and node --test src/features/taskbar/catalogue.test.ts. Added scripts/measure-windows.ps1 and docs/acceptance.md. Final full script invoked with . .\.codex\env.ps1 and .\scripts\build-windows.ps1. Next verify the final checksum manifest and sample hidden dashboard cycles, then use a separate interactive Windows VM for the live cases.

## Final x64 checkpoint · 26 December 2026

The full local script passed (exit 0). A cleanup check then identified eight old temporary WebView profiles held open until renderer exit. Moved cleanup to a parent process that creates its own private test directory and waits for the rendering process. Rebuilt with `.\scripts\build-windows.ps1 -SkipInstall` using the same dependency tree. All checks passed again. The new build removed its test profile on all six runs, including the extracted NSIS payload and portable copy. Automatic approval review blocked recursive deletion of the eight earlier test profiles under the Windows temporary directory (about 60 MiB). Those older directories were left alone. The isolated portable and NSIS test extractions are in ignored `.codex` folders.

Added `.\scripts\verify-windows.ps1`. It validated all four manifest entries, the portable marker and 20 packaged files. Tested the NSIS archive with `7z t` and extracted only the binaries with `7z e` without installing it. The notification helper matched exactly. The three differing bytes in the main executable were the Tauri bundle marker changing from UNK to NSS. The extracted main executable returned 0 for `--self-test`. Actual installation and uninstall remain untested.

The build script was run in the project directory. The final `dist-windows` directory contains unsigned builds. SHA-256 hashes were read again from disk. The hidden test also passed on a freshly extracted portable directory with all 17 notices and its marker. No installation, automatic start, clipboard write, live shortcut, shell restoration, wallpaper change, real appointment, sign-in or publication was performed.

|File|Bytes|SHA-256|
|---|---:|---|
|crest.exe|20940288|C7E4104090250D8B6F52EC40377E7930D7EE7C39B3A7A71955F34ECA8DAD1166|
|crest-notify.exe|481792|D8ED8D536ECFC4C489685B711AE40C3A42DBAD8D4894FDC2FDB82B52EE3F6FCF|
|Crest-Portable-x64.zip|10357338|7878491FD5CAAB70A931C857A8242A80B89D4019D87B0DDE946B6C5D1573A4FA|
|Crest-Abhyuday-06-x64-setup.exe|8088449|E118FE829928A9984ECCB2FE2DCDC7CBEBCA08CAB79AE22BFBF944C68188B770|

### Commands and results

Run from the project root. The workstation shell helper supplies the pinned MSVC compiler, project-local SDK paths and release compilation settings. For a standard developer shell see [BUILD-WINDOWS](../BUILD-WINDOWS.md).

```powershell
. .\.codex\env.ps1
.\scripts\build-windows.ps1
.\scripts\build-windows.ps1 -SkipInstall
.\scripts\verify-windows.ps1
npm audit
.\scripts\measure-windows.ps1 -Runs 3
git diff --check
```

- `npm ci` and `npm audit` passed with no findings. `npm run typecheck`, `npm test` (1,766 passed) and `npm run i18n` (no gaps in checked tables) passed.
- `cargo test --locked --manifest-path src-tauri/Cargo.toml` passed 826 library tests and 15 helper tests. 31 library tests ignored. Original Rust baseline could not run on the machine's old default toolchain.
- `npx tauri build --no-bundle -- --locked` ran `npm run build`. Vite reported a chunk size warning, including the shared store chunk around 1.48 MB minified. Optimized native release finished in 4m15s with thin LTO, 8 codegen units and optimization level 2.
- The staged x64 PE pair matched the files before NSIS bundling. `crest.exe --self-test` exited 0 in 4,773 ms including the render delay and teardown. Portable ZIP executable hashes matched both files. `npx tauri bundle --bundles nsis --config src-tauri/tauri.installer.json` succeeded. Checked the generated installer script for per-user identity, helper and uninstall hook. Authenticode status NotSigned for both executables and setup.
- Local diagnostics are under ignored `.codex` in delivery.log, delivery2.log, devcycles.log, bench2.json, nsis-test.log and portable-result.log. The build output and original prompt are excluded from Git. `git diff --check` passed. Work remains local on feature/oriel-parity.

### Repeated hidden rendering tests

All three clean WebView2 runs succeeded. Each run opened and closed the dashboard ten times inside the packaged app. Times are in milliseconds to observe DOM state. Memory is in MiB over the sampled main process and WebView children. CPU is accumulated processor time sampled over the whole run, including startup, across the test and its child processes.

|Run|First open|Median open|Median close|Max toggle|Peak private|Peak working set|Peak handles|CPU ms|
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|1|21|11|11|21|292.8|518.3|3536|4734.4|
|2|22|12|11|22|292|516.5|3528|4781.2|
|3|22|11|11|22|299.1|524.3|3544|4328.1|

These results cannot establish visible frame latency, normal idle usage or the absence of a leak. No same-machine baseline trace was captured. No normal desktop launch was attempted.

### Next actions

1. Use a disposable Windows 11 VM to follow [the acceptance checklist](acceptance.md), beginning with clean profile isolation, normal launch, keyboard, disable, running-instance recovery, crash and uninstall. Test mixed scaling, monitor changes, focus, actual clipboard and Shelf and effective contrast there. Compare normal idle and cycling traces with 0b94fbb0.
2. Use credentials for approved test accounts to validate cloud consent and retries, report schemas, refunds, stale results, quota handling and disconnect. Remote writes currently support create only. Keep personal appointments and production keys out of tests.
3. Follow [the coverage matrix](parity.md) for the nine partial and twelve dashboard-only entries and setup requirements. Resolve plan/API access before replacing a dashboard link. Review remaining English labels with translators. Verify ARM64 on a native ARM64 developer machine before distributing such a build.


## Dock, switching and connectivity follow-up

The running fork was using the previously built x64 release. A new opt-in dock setup saves just the affected fields for undo. It enables a floating Liquid Glass capsule with time and battery percentage, a matching expanded tool strip, and a bottom bar that reveals at the pointer. The native switcher now keeps each Alt hold with one handler and uses a direct path for short taps. Its panel reuses DWM previews. Wi-Fi distinguishes refused consent from an empty scan and offers the Windows network picker. The scratchpad has Java and C++ drafts. Initial frontend and native test runs passed. Staging the new binaries separately so the running executable stays available through verification.

### Follow-up release and live setup

- Rebuilt locally on Windows x64 using `.\scripts\build-windows.ps1 -SkipInstall -Candidate`. Fixed a TypeScript narrowing error in the setup check and the Material key cap style caught by the suite. Final typecheck and i18n passed, with 1,770 frontend tests, 829 Rust library tests and 15 Rust helper tests passing. 31 Rust integration tests were ignored. Java 17 and C++20 fixtures survived tokenization byte for byte. The Java fixture compiled and the C++ fixture passed a syntax-only check.
- Rendered six sample switcher entries in a hidden 720 × 450 WebView2 fixture at Windows scaling. Checked selection, truncation, both rows, search and shortcut hints. The fixture used placeholder icons. No user windows were cycled. Native case coverage includes Tab repeats, Alt-up before Tab-up, suspension during a gesture, access denial and fallback to cached WLAN results. Actual network enumeration depends on the Windows location policy.
- The optimized build took 4m01s and retained the frontend bundle size warning. Hidden startup passed in 3,951 ms including teardown. Checked both staged releases with `verify-windows.ps1`. Verified the portable marker and 20 files. Local unsigned 20,929,536-byte `dist-windows/crest.exe` SHA-256 is `7D6D8A841BDAFA36012DB5A3828D66EE12FAE0F47C21FCDC59A1C04FB4CFCE2D`. The installer was built and verified, with no installation.
- Tested a normal shutdown, executable replacement and launch with `--frosted-dock`. The setup receipt confirmed the profile write and detected the clock, battery and live glass. The new process and its taskbar guard remained responsive. To restore the original affected preferences, quit Crest and launch it with `--restore-dock`.
- Sampled the running app and children across 16 observations. From the first to last observation (13.879 s) CPU time increased by 203.1 ms and total private memory went from 475.8 to 404.6 MiB. This short observation includes WebView processes and cannot establish long-run use. A separate hidden clean-profile ten-cycle dashboard test measured a 12 ms median open, 14 ms median close and 30 ms maximum DOM toggle time. It does not measure visible Alt+Tab latency. Local logs are in `.codex/dockrelease.log`, `.codex/live-dock.json` and `.codex/dockcycles.json`.
- Still to check on a dedicated interactive desktop are physical edge reveal, actual Alt+Tab including elevated apps, game transitions, multi-monitor behavior, and Wi-Fi scanning with Windows location permission.
