# From the project root, using the MSVC toolchain. No signing or publishing.
[CmdletBinding()]
param([switch]$SkipInstall,[switch]$SkipTests,[switch]$SkipInstaller,[switch]$StageOnly,[switch]$Candidate,[string]$GoogleDesktopJson)
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Run this script on Windows.' }
$root = Split-Path -Parent $PSScriptRoot
function Invoke-CrestBuildStep {
    param([string]$Program,[string[]]$Arguments)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Program $Arguments failed ($LASTEXITCODE)" }
}
function Test-CrestBinary {
    param([string]$File,[int]$Machine)
    $stream = [IO.File]::OpenRead($File)
    $reader = [IO.BinaryReader]::new($stream)
    try {
        if ($stream.Length -lt 65536 -or $reader.ReadUInt16() -ne 0x5A4D) { throw "Invalid executable $File" }
        $stream.Position = 60
        $stream.Position = $reader.ReadInt32()
        if ($reader.ReadInt32() -ne 0x4550 -or $reader.ReadUInt16() -ne $Machine) { throw "Wrong PE architecture $File" }
    } finally { $reader.Dispose() }
}
$oldGoogleDesktopJson=$env:CREST_GOOGLE_DESKTOP_JSON
Push-Location -LiteralPath $root
try {
    if ($GoogleDesktopJson) {
        if ($StageOnly) { throw 'A Google desktop client requires a new build.' }
        $env:CREST_GOOGLE_DESKTOP_JSON=(Resolve-Path -LiteralPath $GoogleDesktopJson -ErrorAction Stop).Path
    }
    $hostLine = (rustc -vV | Select-String '^host:').ToString()
    if ($hostLine -match 'x86_64-pc-windows-msvc') { $arch='x64'; $machine=34404 }
    elseif ($hostLine -match 'aarch64-pc-windows-msvc') { $arch='arm64'; $machine=43620 }
    else { throw 'Use a native x64 or ARM64 MSVC toolchain.' }
    $release=Join-Path $root 'src-tauri\target\release'
    $dest=Join-Path $root 'dist-windows'
    if ($Candidate) { $dest=Join-Path $root '.codex\candidate' }
    if (!$StageOnly) {
        if (!$SkipInstall) { Invoke-CrestBuildStep 'npm.cmd' @('ci') }
        if (!$SkipTests) {
            Invoke-CrestBuildStep 'npm.cmd' @('run','typecheck')
            Invoke-CrestBuildStep 'npm.cmd' @('test')
            Invoke-CrestBuildStep 'npm.cmd' @('run','i18n')
            Invoke-CrestBuildStep 'cargo' @('test','--locked','--manifest-path','src-tauri/Cargo.toml')
        }
        # beforeBuildCommand in tauri.conf.json runs npm run build.
        Invoke-CrestBuildStep 'npx.cmd' @('tauri','build','--no-bundle','--','--locked')
    }
    [void][IO.Directory]::CreateDirectory($dest)
    $names=@('crest.exe','crest-notify.exe')
    foreach ($name in $names) {
        $from = Join-Path $release $name
        Test-CrestBinary $from $machine
        Copy-Item -LiteralPath $from -Destination $dest -Force
        if ((Get-FileHash -LiteralPath $from).Hash -ne (Get-FileHash -LiteralPath (Join-Path $dest $name)).Hash) { throw "Copy failed for $name" }
    }
    Copy-Item -LiteralPath (Join-Path $root 'LICENSE') -Destination $dest -Force
    Copy-Item -LiteralPath (Join-Path $root 'licenses') -Destination $dest -Recurse -Force
    $main = Join-Path $dest 'crest.exe'
    $timer = [Diagnostics.Stopwatch]::StartNew()
    $smoke = Start-Process -FilePath $main -ArgumentList '--self-test' -PassThru -WindowStyle Hidden
    if (!$smoke.WaitForExit(100000)) { $smoke.Kill(); throw 'Self-test timed out.' }
    if ($smoke.ExitCode -ne 0) { throw "Self-test failed with exit code $($smoke.ExitCode)" }
    Write-Host "Unified bar self-test passed in $($timer.ElapsedMilliseconds) ms (includes settling and teardown)."
    $zipName="Crest-Portable-$arch.zip"
    $zipPath=Join-Path $dest $zipName
    & (Join-Path $PSScriptRoot 'portable-package.ps1') -Exe $main -Destination $zipPath
    $zip=[IO.Compression.ZipFile]::OpenRead($zipPath)
    try {
        foreach ($name in @('Crest.exe','crest-notify.exe','Crest.portable','LICENSE')) {
            $entry=$zip.GetEntry("Crest/$name")
            if (!$entry) { throw "Missing zip member $name" }
            if ($name -like '*.exe') {
                $stream=$entry.Open()
                try { $hash=(Get-FileHash -InputStream $stream -Algorithm SHA256).Hash } finally { $stream.Dispose() }
                if ($hash -ne (Get-FileHash -LiteralPath (Join-Path $dest $name)).Hash) { throw "ZIP mismatch $name" }
            }
        }
    } finally { $zip.Dispose() }
    $names+=$zipName
    if (!$SkipInstaller) {
        Invoke-CrestBuildStep 'npx.cmd' @('tauri','bundle','--bundles','nsis','--config','src-tauri/tauri.installer.json')
        $nsisFile = Join-Path $release "nsis\$arch\installer.nsi"
        $compiledScript = Get-Content -LiteralPath $nsisFile -Raw
        foreach ($expected in @('!define PRODUCTNAME "Crest (Abhyuday-06)"','!define INSTALLMODE "currentUser"','!define MAINBINARYNAME "crest"','/oname=crest-notify.exe','!insertmacro NSIS_HOOK_PREUNINSTALL')) {
            if (!$compiledScript.Contains($expected)) { throw "Installer verification failed for $expected" }
        }
        $setup=Get-ChildItem -LiteralPath (Join-Path $release 'bundle\nsis') -Filter '*Abhyuday-06*setup.exe' -File | Sort-Object LastWriteTime -Descending | Select-Object -First 1
        if (!$setup -or $setup.Length -lt 65536) { throw 'No fork installer was produced.' }
        $name = "Crest-Abhyuday-06-$arch-setup.exe"
        Copy-Item -LiteralPath $setup.FullName -Destination (Join-Path $dest $name) -Force
        $names+=$name
    }
    $hashes = foreach ($name in $names) {
        $hash=(Get-FileHash -LiteralPath (Join-Path $dest $name) -Algorithm SHA256).Hash
        "$hash  $name"
    }
    $hashes | Set-Content -LiteralPath (Join-Path $dest 'SHA256SUMS.txt') -Encoding ASCII
    Write-Output $hashes
} finally { $env:CREST_GOOGLE_DESKTOP_JSON=$oldGoogleDesktopJson; Pop-Location }
