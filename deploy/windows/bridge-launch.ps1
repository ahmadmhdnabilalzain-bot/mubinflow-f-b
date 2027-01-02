# What the scheduled task runs. The task starts it again if it ends.
param([Parameter(Mandatory)] [string] $App, [Parameter(Mandatory)] [string] $Data)
$log = Join-Path $Data 'bridge.log'
if ((Test-Path $log) -and (Get-Item $log).Length -gt 10MB) { Move-Item -Force $log "$log.1" }
& (Join-Path $App 'node\node.exe') (Join-Path $App 'bridge\src\main.ts') --data $Data *>> $log
exit $LASTEXITCODE
