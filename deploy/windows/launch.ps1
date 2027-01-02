# What the scheduled task runs: the supervisor of the version that is current. It ends with code 75 after putting in a
# new version, and is then started again from that one.
param([Parameter(Mandatory)] [string] $App, [Parameter(Mandatory)] [string] $Data)
$log = Join-Path $Data 'logs\service.log'
New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null
do {
  $release = (Get-Content -Raw (Join-Path $Data 'current-version')).Trim()
  $node = Join-Path $release 'node\node.exe'
  if ((Test-Path $log) -and (Get-Item $log).Length -gt 10MB) { Move-Item -Force $log "$log.1" }
  & $node (Join-Path $release 'deploy\box\cli.ts') run --home $Data *>> $log
  $code = $LASTEXITCODE
} while ($code -eq 75)
exit $code
