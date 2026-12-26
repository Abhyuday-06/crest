# Read-only verification for an existing local build. Does not launch anything.
[CmdletBinding()]
param([ValidateSet('x64','arm64')][string]$Architecture='x64',[switch]$Candidate)
$ErrorActionPreference='Stop'
$project=Split-Path -Parent $PSScriptRoot
$dest=Join-Path $project 'dist-windows'
if ($Candidate) { $dest=Join-Path $project '.codex\candidate' }
$archive="Crest-Portable-$Architecture.zip"
$setup="Crest-Abhyuday-06-$Architecture-setup.exe"
$required=@('crest.exe','crest-notify.exe',$archive)
$hashes=@{}
foreach ($line in Get-Content -LiteralPath (Join-Path $dest 'SHA256SUMS.txt')) {
    if ($line -notmatch '^([0-9a-f]{64})  ([a-z0-9._-]+)$') {throw 'Invalid manifest entry.'}
    $name=$Matches[2]
    $digest=$Matches[1]
    if ($name -notin ($required + $setup) -or $hashes.ContainsKey($name)) {throw "Unexpected or duplicate filename $name"}
    $file=Join-Path $dest $name
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $digest) {throw "Checksum mismatch for $name"}
    $hashes[$name]=$digest
    Write-Output "Verified $name"
}
foreach ($name in $required) {if (!$hashes.ContainsKey($name)) {throw "Missing $name"}}
if (!$hashes.ContainsKey($setup) -and (Test-Path -LiteralPath (Join-Path $dest $setup))) {Write-Warning 'Setup exists outside the manifest. Treat it as stale.'}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip=[IO.Compression.ZipFile]::OpenRead((Join-Path $dest $archive))
try {
    $files=@('Crest.exe','crest-notify.exe','LICENSE')
    $files+=@(Get-ChildItem -LiteralPath (Join-Path $project 'licenses') -File | ForEach-Object { 'licenses/'+$_.Name })
    if (!$zip.GetEntry('Crest/Crest.portable')) {throw 'Missing portable marker.'}
    $allowed=@($files)+@('Crest.portable','README-portable.txt')
    $seen=@{}
    foreach ($entry in $zip.Entries) {
        if ($entry.FullName -notmatch '^Crest/(licenses/)?[^/\\:]+$' -or $entry.FullName.Substring(6) -cnotin $allowed -or $seen.ContainsKey($entry.FullName)) {throw 'Unexpected ZIP entry.'}
        $seen[$entry.FullName]=$true
    }
    foreach ($name in $files) {
        $entry=$zip.GetEntry("Crest/$name")
        if (!$entry) {throw "Missing $name from ZIP"}
        $onDisk=(Get-FileHash -LiteralPath (Join-Path $dest $name) -Algorithm SHA256).Hash
        if (!$hashes.ContainsKey($name) -and $onDisk -ne (Get-FileHash -LiteralPath (Join-Path $project $name) -Algorithm SHA256).Hash) {throw "License mismatch for $name"}
        $stream=$entry.Open()
        try {
            if ((Get-FileHash -InputStream $stream -Algorithm SHA256).Hash -ne $onDisk) {throw "ZIP mismatch for $name"}
        } finally { $stream.Dispose() }
    }
    Write-Output "Verified the portable marker and $($files.Count) files against the staged folder."
} finally { $zip.Dispose() }
