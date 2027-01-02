# Run by the installer, as administrator. Sets the data folder's rights, installs or stages the version, and makes
# Windows start MubinFlow with the computer. All other work is in deploy\box, which is tested on every platform.
param(
  [Parameter(Mandatory)] [string] $App,
  [Parameter(Mandatory)] [string] $Data,
  [Parameter(Mandatory)] [string] $Version,
  [string] $Answers = '',
  [string] $Result = ''
)
$ErrorActionPreference = 'Stop'
# Whatever stops this script is written where the installer tells people to look.
trap {
  New-Item -ItemType Directory -Force -Path $Data | Out-Null
  "$_`n$($_.InvocationInfo.PositionMessage)" | Out-File -FilePath (Join-Path $Data 'setup.log') -Append -Encoding utf8
  exit 1
}
$release = Join-Path $App "versions\$Version"
$node = Join-Path $release 'node\node.exe'
$existing = Test-Path (Join-Path $Data 'current-version')
New-Item -ItemType Directory -Force -Path $Data | Out-Null

# Only administrators, Windows itself and the service's account may read the data. By their numbers, so that it works
# in every language of Windows: administrators, system, network service, and who is installing.
$me = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
icacls $Data /inheritance:r /grant:r '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-18:(OI)(CI)F' '*S-1-5-20:(OI)(CI)M' "*${me}:(OI)(CI)F" /Q | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'The rights of the data folder could not be set' }

$arguments = @((Join-Path $release 'deploy\box\cli.ts'), 'setup', '--home', $Data, '--release', $release,
  '--pg-bin', (Join-Path $App 'pgsql\bin'))
if ($Answers) { $arguments += @('--answers', $Answers) }
if ($Result) { $arguments += @('--result', $Result) }
$log = Join-Path $Data 'setup.log'
$ErrorActionPreference = 'Continue'
& $node @arguments *>&1 | Out-File -FilePath $log -Encoding utf8
$code = $LASTEXITCODE
$ErrorActionPreference = 'Stop'
if ($code -ne 0) { throw "Setup failed. See $log" }
# What an administrator created must stay writable for the service.
icacls $Data /grant '*S-1-5-20:(OI)(CI)M' /T /C /Q | Out-Null

# Usually 80 and 443, or others when a program on this computer uses those.
$ports = foreach ($name in 'MF_HTTP_PORT', 'MF_HTTPS_PORT') {
  (Get-Content (Join-Path $Data 'settings.env')) -match "^$name=" -replace "^$name=", ''
}
$address = 'http://localhost'
if ($ports[0] -ne '80') { $address += ":$($ports[0])" }
Set-Content -Path (Join-Path ([Environment]::GetFolderPath('CommonDesktopDirectory')) 'MubinFlow.url') `
  -Value '[InternetShortcut]', "URL=$address" -Encoding ascii

if ($existing) { exit 0 }

# Devices of the venue only: the local network, whatever Windows calls it.
Remove-NetFirewallRule -Group 'MubinFlow server' -ErrorAction SilentlyContinue
foreach ($port in $ports) {
  New-NetFirewallRule -DisplayName "MubinFlow $port" -Group 'MubinFlow server' -Direction Inbound -Action Allow -Protocol TCP -LocalPort $port `
    -RemoteAddress LocalSubnet | Out-Null
}
# A server that sleeps serves nobody.
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0

$launch = Join-Path $App 'launch.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$launch`" -App `"$App`" -Data `"$Data`""
$trigger = New-ScheduledTaskTrigger -AtStartup
# Without these Windows stops a task after three days, or on battery.
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -RestartCount 999 `
  -RestartInterval (New-TimeSpan -Minutes 1)
$principal = New-ScheduledTaskPrincipal -UserId 'S-1-5-20' -LogonType ServiceAccount
Register-ScheduledTask -TaskName 'MubinFlow' -Action $action -Trigger $trigger -Settings $settings `
  -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName 'MubinFlow'
