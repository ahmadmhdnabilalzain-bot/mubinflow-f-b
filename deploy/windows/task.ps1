# The owner's shortcuts: back up now, or put a backup back. Asks for administrator rights by itself.
param(
  [Parameter(Mandatory)] [ValidateSet('backup', 'restore', 'status')] [string] $Do,
  [Parameter(Mandatory)] [string] $App,
  [Parameter(Mandatory)] [string] $Data
)
$ErrorActionPreference = 'Stop'
$admin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $admin) {
  Start-Process powershell.exe -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Do $Do -App `"$App`" -Data `"$Data`""
  exit
}
$release = (Get-Content -Raw (Join-Path $Data 'current-version')).Trim()
$node = Join-Path $release 'node\node.exe'
$cli = Join-Path $release 'deploy\box\cli.ts'
try {
  if ($Do -eq 'restore') {
    Get-ChildItem (Join-Path $Data 'backups') -Filter '*.dump' | Sort-Object Name | ForEach-Object { Write-Host $_.Name }
    $name = Read-Host 'Type the name of the backup to put back (everything entered after it will be gone)'
    if (-not $name) { exit }
    & (Join-Path $App 'stop.ps1') -App $App -Data $Data
    & $node $cli restore $name --home $Data
    Start-ScheduledTask -TaskName 'MubinFlow'
  } else {
    & $node $cli $Do --home $Data
  }
} finally {
  Read-Host 'Press Enter to close'
}
