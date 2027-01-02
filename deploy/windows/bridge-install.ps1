# Run by the bridge installer, as administrator. Connects this computer and makes Windows start the bridge with it,
# in the same way as the server's install.ps1.
param(
  [Parameter(Mandatory)] [string] $App,
  [Parameter(Mandatory)] [string] $Data,
  [string] $Server = '',
  [string] $Code = ''
)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force -Path $Data | Out-Null

# The connection is a key to the venue: only administrators, Windows itself and the service's account may read it.
$me = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
icacls $Data /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' '*S-1-5-20:(OI)(CI)M' "*${me}:(OI)(CI)F" /Q | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'The rights of the data folder could not be set' }

if ($Code) {
  $ErrorActionPreference = 'Continue'
  & (Join-Path $App 'node\node.exe') (Join-Path $App 'bridge\src\main.ts') --server $Server --code $Code `
    --data $Data --connect-only *>&1 | Out-File -FilePath (Join-Path $Data 'setup.log') -Encoding utf8
  $exit = $LASTEXITCODE
  $ErrorActionPreference = 'Stop'
  if ($exit -ne 0) { throw 'Could not connect' }
  icacls $Data /grant '*S-1-5-20:(OI)(CI)M' /T /C /Q | Out-Null
}

# A computer that sleeps prints nothing.
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

$launch = Join-Path $App 'bridge-launch.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$launch`" -App `"$App`" -Data `"$Data`""
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -RestartCount 999 `
  -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId 'S-1-5-20' -LogonType ServiceAccount
Register-ScheduledTask -TaskName 'MubinFlow Bridge' -Action $action -Trigger $trigger -Settings $settings `
  -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName 'MubinFlow Bridge'
