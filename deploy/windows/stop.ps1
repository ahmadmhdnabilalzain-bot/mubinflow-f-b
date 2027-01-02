# Stops the service and everything it started. The database is closed properly first.
param([Parameter(Mandatory)] [string] $App, [Parameter(Mandatory)] [string] $Data)
Stop-ScheduledTask -TaskName 'MubinFlow' -ErrorAction SilentlyContinue
$own = { Get-Process -Name node, postgres, powershell -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$App\*" } }
& $own | Where-Object Name -eq 'node' | Stop-Process -Force
$database = Join-Path $Data 'database'
if (Test-Path (Join-Path $database 'postmaster.pid')) {
  & (Join-Path $App 'pgsql\bin\pg_ctl.exe') stop -m fast -D $database | Out-Null
}
