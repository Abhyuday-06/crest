# Default: run only the hidden, temporary-profile WebView test.
# -TargetId samples a SPECIFIC already-running Crest and its WebView children.
[CmdletBinding(DefaultParameterSetName='Smoke')]
param(
    [Parameter(ParameterSetName='Smoke')][ValidateRange(1,20)][int]$Runs=1,
    [Parameter(Mandatory,ParameterSetName='Attach')][ValidateRange(1,2147483647)][int]$TargetId,
    [Parameter(ParameterSetName='Attach')][ValidateRange(5,3600)][int]$Seconds=60
)
$ErrorActionPreference='Stop'
function Measure-CrestTree {
    param([Diagnostics.Process]$Root, [int]$Limit)
    $watch=[Diagnostics.Stopwatch]::StartNew()
    $cpu=@{}
    $cpuMs=0.0
    while(!$Root.HasExited -and $watch.Elapsed.TotalSeconds -lt $Limit) {
        $tree=@{}
        $tree[$Root.Id]=$true
        $hosts=Get-CimInstance Win32_Process -Filter "Name='msedgewebview2.exe' OR Name='crest.exe'" -Property ProcessId,ParentProcessId
        do {
            $before=$tree.Count
            foreach ($child in $hosts) {
                if ($tree.ContainsKey([int]$child.ParentProcessId)) { $tree[[int]$child.ProcessId]=$true }
            }
        } while ($tree.Count -gt $before)
        if ($Root.HasExited) { break }
        $ws=0L
        $privateBytes=0L
        $handles=0
        foreach ($proc in (Get-Process -Id @($tree.Keys) -ErrorAction SilentlyContinue)) {
            try {
                if ($proc.HasExited) {continue}
                $used=$proc.TotalProcessorTime.TotalMilliseconds
                if ($cpu.ContainsKey($proc.Id)) { $cpuMs+=[Math]::Max(0.0,$used-$cpu[$proc.Id]) }
                $cpu[$proc.Id]=$used
                $ws+=$proc.WorkingSet64
                $privateBytes+=$proc.PrivateMemorySize64
                $handles+=$proc.HandleCount
            } catch [System.InvalidOperationException] { continue }
        }
        [pscustomobject]@{
            ElapsedMs=$watch.ElapsedMilliseconds
            CpuMs=[Math]::Round($cpuMs,1)
            WorkingSetMiB=[Math]::Round($ws/1MB,1)
            PrivateMiB=[Math]::Round($privateBytes/1MB,1)
            Handles=$handles
            Processes=$tree.Count
        }
        [void]$Root.WaitForExit(400)
    }
}
if ($PSCmdlet.ParameterSetName -eq 'Attach') {
    $rootProcess=Get-Process -Id $TargetId -ErrorAction Stop
    if ($rootProcess.ProcessName -ne 'crest') {throw 'Provide the process ID of the intended Crest instance.'}
    Measure-CrestTree -Root $rootProcess -Limit $Seconds
    return
}

$exe=Join-Path (Split-Path -Parent $PSScriptRoot) 'dist-windows\crest.exe'
for ($i=1; $i -le $Runs; $i++) {
    $log=[IO.Path]::GetTempFileName()
    try {
        $app=Start-Process -FilePath $exe -ArgumentList '--self-test','--cycles' -PassThru -WindowStyle Hidden -RedirectStandardOutput $log
        $sample=@(Measure-CrestTree -Root $app -Limit 95)
        if (!$app.WaitForExit(5000)) { $app.Kill(); throw 'Renderer test timed out' }
        $app.WaitForExit()
        if ($app.ExitCode -ne 0) { throw "Renderer test returned $($app.ExitCode)" }
        $metrics=Get-Content -LiteralPath $log | Where-Object { $_ -match '^\{"toggleMs":' } | Select-Object -Last 1
        if (!$metrics) {throw 'Missing renderer timing data. Rebuild before measuring.'}
        $times=($metrics | ConvertFrom-Json).toggleMs
        if ($times.Count -ne 20 -or $sample.Count -lt 2) { throw 'Incomplete sample' }
        $open=@(0..9 | ForEach-Object {$times[2*$_]} | Sort-Object)
        $close=@(0..9 | ForEach-Object {$times[2*$_+1]} | Sort-Object)
        [pscustomobject]@{
            Run=$i
            FirstOpenMs=$times[0]
            MedianOpenMs=($open[4]+$open[5])/2
            MedianCloseMs=($close[4]+$close[5])/2
            MaxToggleMs=($times|Measure-Object -Maximum).Maximum
            SampledPeakPrivateMiB=($sample|Measure-Object PrivateMiB -Maximum).Maximum
            SampledPeakWorkingSetMiB=($sample|Measure-Object WorkingSetMiB -Maximum).Maximum
            SampledPeakHandles=($sample|Measure-Object Handles -Maximum).Maximum
            SampledCpuMs=$sample[-1].CpuMs
            Samples=$sample.Count
        }
    } finally { Remove-Item -LiteralPath $log -ErrorAction SilentlyContinue }
}
