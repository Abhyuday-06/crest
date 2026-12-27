# Installs the pinned Microsoft Graph authentication module for this fork only.
# No admin rights or changes to PowerShell execution policy or PSModulePath.
[CmdletBinding()]
param([string]$Package)
$ErrorActionPreference='Stop'
$version='2.42.0'
$digest='25B730D422C9FD41E10543ED524794A16A501AD47D300DFBB8EA861C30F3B802'
$folder=Join-Path $env:LOCALAPPDATA 'io.github.abhyuday06.crest\Graph'
$dest=Join-Path $folder $version
if (Test-Path -LiteralPath $dest) { throw 'This version already exists. Check the existing installation first.' }
$stage=Join-Path $folder ([Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($stage)
if (!$Package) {
    $Package=Join-Path $stage 'graph.zip'
    Invoke-WebRequest -UseBasicParsing -Uri "https://www.powershellgallery.com/api/v2/package/Microsoft.Graph.Authentication/$version" -OutFile $Package
}
if ((Get-FileHash -LiteralPath $Package -Algorithm SHA256).Hash -ne $digest) { throw 'Package verification failed' }
$module=Join-Path $stage 'module'
Expand-Archive -LiteralPath $Package -DestinationPath $module
foreach($ext in 'psd1','psm1','dll'){
    $signature=Get-AuthenticodeSignature -LiteralPath (Join-Path $module "Microsoft.Graph.Authentication.$ext")
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '^CN=Microsoft Corporation,') {throw 'Microsoft signature check failed'}
}
if (![IO.Path]::GetFullPath($module).StartsWith([IO.Path]::GetFullPath($folder)+'\',[StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($dest)) -ne [IO.Path]::GetFullPath($folder)) {throw 'Unexpected path'}
Move-Item -LiteralPath $module -Destination $dest
Write-Output "Verified Microsoft.Graph.Authentication $version for Crest."
