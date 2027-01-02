# On a clean Windows runner: installs the bridge silently, sees it print, installs the same again, and removes it.
param([Parameter(Mandatory)] [string] $Installer)
$ErrorActionPreference = 'Stop'
$data = Join-Path $env:ProgramData 'MubinFlow Bridge'
$app = Join-Path $env:ProgramFiles 'MubinFlow Bridge'
$proof = Join-Path $env:TEMP 'bridge-printed.json'
Remove-Item $proof -ErrorAction SilentlyContinue
$server = Start-Process node -ArgumentList 'deploy/windows/bridge-smoke-server.ts', '4999', "`"$proof`"" -PassThru

function Install([string[]] $more) {
  $run = Start-Process $Installer -ArgumentList (@('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/LOG=bridge-installer.log') + $more) -Wait -PassThru
  if ($run.ExitCode -ne 0) {
    Get-Content bridge-installer.log -Tail 40
    Get-Content (Join-Path $data 'setup.log') -ErrorAction SilentlyContinue
    throw "The installer ended with $($run.ExitCode)"
  }
}
function Wait-Printed {
  foreach ($i in 1..60) {
    if (Test-Path $proof) { return Get-Content -Raw $proof | ConvertFrom-Json }
    Start-Sleep 2
  }
  Get-Content (Join-Path $data 'bridge.log') -Tail 40 -ErrorAction SilentlyContinue
  throw 'Nothing was printed'
}

try {
  Install @('/SERVER=http://127.0.0.1:4999', '/CODE=12345678')
  $first = Wait-Printed
  if (-not $first.printed -or $first.result.result -ne 'done') { throw 'The page did not reach the printer' }
  if ((Get-ScheduledTask 'MubinFlow Bridge').Principal.UserId -notmatch 'NETWORK SERVICE|S-1-5-20') { throw 'The service runs as the wrong account' }

  # Again, as an update would: no code asked, still connected.
  Install @()
  Start-Sleep 5
  if ((Get-ScheduledTask 'MubinFlow Bridge').State -ne 'Running') { throw 'Not running after the update' }

  $uninstall = Start-Process (Join-Path $app 'unins000.exe') -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES' -Wait -PassThru
  if ($uninstall.ExitCode -ne 0) { throw 'Uninstall failed' }
  Start-Sleep 5
  if (Get-ScheduledTask 'MubinFlow Bridge' -ErrorAction SilentlyContinue) { throw 'The task is still there' }
  Write-Host 'All good'
} finally {
  Stop-Process -Id $server.Id -ErrorAction SilentlyContinue
}
