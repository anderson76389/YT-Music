param([string]$Output,[string]$PhaseFile,[string]$StopFile)
$ErrorActionPreference = 'Stop'
$cores = [Environment]::ProcessorCount
$clock = [Diagnostics.Stopwatch]::StartNew()
$previous = @{}
$previousRaw = @{}
$last = $clock.Elapsed.TotalSeconds
$cimWarning = $false
while (-not (Test-Path -LiteralPath $StopFile)) {
  $now = $clock.Elapsed.TotalSeconds
  $elapsed = $now - $last
  $items = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '^YT[- ]?Music$' })
  $next = @{}
  $cpuSeconds = 0.0
  $cpuTicksTotal = [int64]0
  $matched = 0
  $working = 0.0
  $private = 0.0
  foreach ($p in $items) {
    try {
      $p.Refresh()
      $working += $p.WorkingSet64
      $private += $p.PrivateMemorySize64
      $key = [string]$p.Id
      $start = $p.StartTime.ToUniversalTime().Ticks
      $ticks = [int64]$p.TotalProcessorTime.Ticks
      $cpuTicksTotal += $ticks
      $next[$key] = @{ start = $start; ticks = $ticks }
      if ($previous.ContainsKey($key) -and $previous[$key].start -eq $start -and $ticks -ge $previous[$key].ticks) {
        $cpuSeconds += ($ticks - $previous[$key].ticks) / 10000000.0
        $matched++
      }
    } catch {}
  }
  # Independent raw Windows performance counters. PercentProcessorTime in
  # PerfRawData is a cumulative 100 ns value, not already a percentage.
  $nextRaw = @{}
  $rawPercent = 0.0
  $rawMatched = 0
  $rawTicksTotal = [decimal]0
  try {
    $raw = @(Get-CimInstance -ClassName Win32_PerfRawData_PerfProc_Process -Filter "Name LIKE 'YT Music%' OR Name LIKE 'YT-Music%'" -ErrorAction Stop)
    foreach ($r in $raw) {
      $key = [string]$r.IDProcess
      $ticks = [decimal]$r.PercentProcessorTime
      $time = [decimal]$r.Timestamp_Sys100NS
      $start = [decimal]$r.ElapsedTime
      $rawTicksTotal += $ticks
      $nextRaw[$key] = @{ start = $start; ticks = $ticks; time = $time }
      if ($previousRaw.ContainsKey($key) -and $previousRaw[$key].start -eq $start -and $time -gt $previousRaw[$key].time -and $ticks -ge $previousRaw[$key].ticks) {
        $rawPercent += [double](100*($ticks-$previousRaw[$key].ticks)/($time-$previousRaw[$key].time)/$cores)
        $rawMatched++
      }
    }
  } catch {
    if (-not $cimWarning) { Write-Warning "CIM CPU counter unavailable: $_"; $cimWarning = $true }
  }
  $phase = if (Test-Path -LiteralPath $PhaseFile) { (Get-Content -LiteralPath $PhaseFile -Raw).Trim() } else { 'startup' }
  $totalCPU = if ($matched -gt 0 -and $elapsed -gt 0) { [Math]::Round(100*$cpuSeconds/($elapsed*$cores),5) } else { '' }
  $coreCPU = if ($matched -gt 0 -and $elapsed -gt 0) { [Math]::Round(100*$cpuSeconds/$elapsed,5) } else { '' }
  $cimCPU = if ($rawMatched -gt 0) { [Math]::Round($rawPercent,5) } else { '' }
  [pscustomobject]@{
    timestamp = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    phase = $phase
    processes = $items.Count
    logical_cores = $cores
    cpu_percent_total = $totalCPU
    cpu_percent_one_core = $coreCPU
    matched_cpu_processes = $matched
    cpu_ticks_total = $cpuTicksTotal
    cim_cpu_percent_total = $cimCPU
    matched_cim_processes = $rawMatched
    cim_ticks_total = $rawTicksTotal
    working_set_mib = [Math]::Round($working/1MB,2)
    private_commit_mib = [Math]::Round($private/1MB,2)
  } | Export-Csv -LiteralPath $Output -NoTypeInformation -Append -Encoding UTF8
  $previous = $next
  $previousRaw = $nextRaw
  $last = $now
  Start-Sleep -Seconds 2
}
