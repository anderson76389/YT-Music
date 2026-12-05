$ErrorActionPreference = 'Stop'
$root = (Resolve-Path 'release-test').Path
$install = Join-Path $env:RUNNER_TEMP 'YTMusicValidation'
function Test-Smoke([string]$exe, [string]$name, [bool]$portable) {
  $marker = Join-Path $root ($name + '.json')
  Remove-Item -LiteralPath $marker -ErrorAction SilentlyContinue
  $env:YTMD_SMOKE_RESULT = $marker
  $watch = [Diagnostics.Stopwatch]::StartNew()
  try {
    $proc = Start-Process -FilePath $exe -PassThru
    while ($watch.Elapsed.TotalSeconds -lt 100 -and -not (Test-Path -LiteralPath $marker)) {
      Start-Sleep -Milliseconds 250
    }
    if (-not (Test-Path -LiteralPath $marker)) { throw "Aucun resultat $name" }
    $report = Get-Content -LiteralPath $marker -Raw | ConvertFrom-Json
    $report | ConvertTo-Json -Depth 10 | Write-Host
    foreach ($key in @('bridgeReady','menuClicksPass','settingsPass','miniPlayerPass','qualityPass','windowCreated')) {
      if ($report.$key -ne $true) { throw "$name : echec $key" }
    }
    if ($report.portable -ne $portable) { throw "$name : mauvais type d'executable" }
    Write-Host ("SMOKE_OK {0} : {1:N2}s (test complet, pas temps d'affichage)" -f $name, $watch.Elapsed.TotalSeconds)
    # The marker is written just before app.exit; do not start another instance too early.
    try { $null = $proc.WaitForExit(15000) } catch {}
    Start-Sleep -Seconds 2
  } finally { Remove-Item Env:\YTMD_SMOKE_RESULT -ErrorAction SilentlyContinue }
}
Test-Smoke (Join-Path $root 'YT-Music-Portable-Windows-x64.exe') 'portable' $true
$setup = Start-Process -FilePath (Join-Path $root 'YT-Music-Setup-Windows-x64.exe') -ArgumentList "/S /D=$install" -Wait -PassThru
if ($setup.ExitCode -ne 0) { throw "Installation NSIS : $($setup.ExitCode)" }
$exe = Get-ChildItem -LiteralPath $install -Filter 'YT Music.exe' -File -Recurse | Select-Object -First 1
if (-not $exe) { throw 'Application installee introuvable' }
Test-Smoke $exe.FullName 'setup-premier-lancement' $false
Test-Smoke $exe.FullName 'setup-redemarrage' $false
$uninstall = Get-ChildItem -LiteralPath $install -Filter 'Uninstall*.exe' -File | Select-Object -First 1
if (-not $uninstall) { throw 'Desinstallateur absent' }
$null = Start-Process -FilePath $uninstall.FullName -ArgumentList '/S' -Wait -PassThru
$until = (Get-Date).AddSeconds(30)
while ((Test-Path -LiteralPath $exe.FullName) -and (Get-Date) -lt $until) { Start-Sleep -Milliseconds 500 }
if (Test-Path -LiteralPath $exe.FullName) { throw 'Executable toujours present apres desinstallation' }
Write-Host 'SETUP_INSTALL_RESTART_UNINSTALL_OK'
