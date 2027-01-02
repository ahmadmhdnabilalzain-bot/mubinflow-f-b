# On a clean Windows runner: installs silently the way a customer's computer would, uses it, backs up, installs the
# same again, and removes it. Nothing here runs on a developer's machine.
param([Parameter(Mandatory)] [string] $Installer)
$ErrorActionPreference = 'Stop'
$data = Join-Path $env:ProgramData 'MubinFlow'
$app = Join-Path $env:ProgramFiles 'MubinFlow'

# Everything that tells why it does not work.
function Show-Cause {
  $ErrorActionPreference = 'Continue'
  Write-Host '--- installer.log'; Get-Content installer.log -Tail 30 | Out-Host
  Write-Host '--- data folder'; Get-ChildItem $data -Force | Select-Object Mode, Length, Name | Format-Table | Out-Host
  foreach ($log in @(Join-Path $data 'setup.log') + @(Get-ChildItem (Join-Path $data 'logs') -File -ErrorAction SilentlyContinue).FullName) {
    if ($log) { Write-Host "--- $log"; Get-Content $log -Tail 60 -ErrorAction SilentlyContinue | Out-Host }
  }
  Write-Host '--- task'; Get-ScheduledTask MubinFlow -ErrorAction SilentlyContinue | Get-ScheduledTaskInfo | Format-List | Out-Host
  Write-Host '--- port 80'; Get-NetTCPConnection -LocalPort 80 -State Listen -ErrorAction SilentlyContinue | Format-Table | Out-Host
  Write-Host '--- programs'; Get-Process node, postgres, caddy -ErrorAction SilentlyContinue | Select-Object Name, Id, Path | Format-Table | Out-Host
}
function Install {
  $run = Start-Process $Installer -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/LOG=installer.log' -Wait -PassThru
  if ($run.ExitCode -ne 0) {
    Show-Cause
    throw "The installer ended with $($run.ExitCode)"
  }
}
# Where the shortcut on the desktop leads, as a person would open it.
function Address {
  $shortcut = Join-Path ([Environment]::GetFolderPath('CommonDesktopDirectory')) 'MubinFlow.url'
  ((Get-Content $shortcut) -match '^URL=') -replace '^URL=', ''
}
function Uninstall {
  $uninstall = Start-Process (Join-Path $app 'unins000.exe') -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES' -Wait -PassThru
  if ($uninstall.ExitCode -ne 0) { throw 'Uninstall failed' }
  Start-Sleep 5
  if (Get-ScheduledTask MubinFlow -ErrorAction SilentlyContinue) { throw 'The task is still there' }
  if (Get-NetFirewallRule -Group 'MubinFlow server' -ErrorAction SilentlyContinue) { throw 'The firewall is still open' }
}
function Wait-Healthy {
  foreach ($i in 1..60) {
    try { return Invoke-RestMethod "$(Address)/api/health" -TimeoutSec 2 } catch { Start-Sleep 2 }
  }
  Show-Cause
  throw 'The server does not answer'
}

# This computer has Windows' own web server on port 80, as a computer a venue already owns may have.
if (-not (Get-NetTCPConnection -LocalPort 80 -State Listen -ErrorAction SilentlyContinue)) { Start-Service W3SVC }
Install
if ((Address) -eq 'http://localhost') { throw 'Port 80 is taken and was chosen all the same' }
if ((Wait-Healthy).node -ne 'venue') { throw 'Not a venue server' }
$body = @{ companyName = 'Palm'; ownerName = 'Noura'; email = 'owner@example.com'; password = 'correct horse battery'
  language = 'en'; branch = @{ name = 'Marina'; emirate = 'DXB'; venueTypes = @('restaurant') } } | ConvertTo-Json -Depth 4
Invoke-RestMethod "$(Address)/api/identity/sign-up" -Method Post -ContentType 'application/json' -Body $body | Out-Null
$release = (Get-Content -Raw (Join-Path $data 'current-version')).Trim()
& (Join-Path $release 'node\node.exe') (Join-Path $release 'deploy\box\cli.ts') backup --home $data
if ($LASTEXITCODE -ne 0) { throw 'The backup failed' }
$status = Get-Content (Join-Path $data 'status\status.jsonl') | ForEach-Object { $_ | ConvertFrom-Json }
foreach ($kind in 'backup', 'restore_test') {
  if (-not ($status | Where-Object { $_.kind -eq $kind -and $_.ok })) { throw "No successful $kind" }
}
if ((Get-ScheduledTask MubinFlow).Principal.UserId -notmatch 'NETWORK SERVICE|S-1-5-20') { throw 'The service runs as the wrong account' }

$env:PGPASSWORD = ((Get-Content (Join-Path $data 'settings.env')) -match '^MF_ADMIN_PASSWORD=') -replace '^MF_ADMIN_PASSWORD=', ''
$provider = & (Join-Path $app 'pgsql\bin\psql.exe') -h 127.0.0.1 -p 5433 -U mubinflow -d mubinflow -tAc 'select datlocprovider from pg_database where datname = current_database()'
if ($provider -ne 'i') { throw "The database does not sort with ICU: $provider" }

# Again, as an update would: the records stay.
Install
Wait-Healthy | Out-Null

# As after a restart of the computer.
& (Join-Path $app 'stop.ps1') -App $app -Data $data
Start-ScheduledTask MubinFlow
Wait-Healthy | Out-Null
$login = @{ email = 'owner@example.com'; password = 'correct horse battery' } | ConvertTo-Json
Invoke-RestMethod "$(Address)/api/identity/login" -Method Post -ContentType 'application/json' -Body $login | Out-Null

Uninstall
if (-not (Test-Path (Join-Path $data 'backups'))) { throw 'Uninstalling must keep the records' }

# A computer with nothing on port 80 gets the plain address.
Remove-Item -Recurse -Force $data
Stop-Service W3SVC, WAS -Force
Install
if ((Address) -ne 'http://localhost') { Show-Cause; throw "Port 80 is free, and $(Address) was chosen" }
Wait-Healthy | Out-Null
Uninstall
Write-Host 'All good'
