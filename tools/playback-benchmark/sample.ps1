param([string]$Output,[string]$PhaseFile,[string]$StopFile)
$ErrorActionPreference = 'Stop'
$cores = [Environment]::ProcessorCount
$clock = [Diagnostics.Stopwatch]::StartNew()
$previous = @{}
$last = $clock.Elapsed.TotalSeconds
while (-not (Test-Path -LiteralPath $StopFile)) {
  $now = $clock.Elapsed.TotalSeconds
  $elapsed = $now - $last
  $items = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match '^YT[- ]?Music$' })
  $next = @{}
  $cpuSeconds = 0.0
  $working = 0.0
  $private = 0.0
  foreach ($p in $items) {
    try {
      $key = "$($p.Id):$($p.StartTime.Ticks)"
      $cpu = [double]$p.CPU
      $next[$key] = $cpu
      if ($previous.ContainsKey($key)) { $cpuSeconds += [Math]::Max(0, $cpu - $previous[$key]) }
      $working += $p.WorkingSet64
      $private += $p.PrivateMemorySize64
    } catch {}
  }
  $phase = if (Test-Path -LiteralPath $PhaseFile) { (Get-Content -LiteralPath $PhaseFile -Raw).Trim() } else { 'startup' }
  $totalCPU = if ($previous.Count -gt 0 -and $elapsed -gt 0) { [Math]::Round(100*$cpuSeconds/($elapsed*$cores),3) } else { '' }
  $coreCPU = if ($previous.Count -gt 0 -and $elapsed -gt 0) { [Math]::Round(100*$cpuSeconds/$elapsed,3) } else { '' }
  [pscustomobject]@{
    timestamp = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    phase = $phase
    processes = $items.Count
    logical_cores = $cores
    cpu_percent_total = $totalCPU
    cpu_percent_one_core = $coreCPU
    working_set_mib = [Math]::Round($working/1MB,2)
    private_commit_mib = [Math]::Round($private/1MB,2)
  } | Export-Csv -LiteralPath $Output -NoTypeInformation -Append -Encoding UTF8
  $previous = $next
  $last = $now
  Start-Sleep -Seconds 2
}
