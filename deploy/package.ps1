# Builds netquill-release.tar.gz from your PC, ready to upload to the VPS.
# Leaves out secrets (.env), local data and anything npm can reinstall.
#
#   powershell -ExecutionPolicy Bypass -File deploy\package.ps1      (run inside the app folder)

$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
$name = 'netquill-release.tar.gz'
if (Test-Path $name) { Remove-Item $name -Confirm:$false }

# Use Windows' built-in tar (bsdtar). Git's GNU tar misreads "C:" paths.
$tar = Join-Path $env:SystemRoot 'System32\tar.exe'
if (-not (Test-Path $tar)) { $tar = 'tar' }

& $tar -czf $name `
  --exclude=node_modules `
  --exclude=.env `
  --exclude=.git `
  --exclude=deploy/vps.local.ps1 `
  --exclude=./data `
  --exclude=$name `
  --exclude=contracts-dev/artifacts `
  --exclude=contracts-dev/cache `
  --exclude=contracts-dev/.env `
  .
if ($LASTEXITCODE -ne 0) { throw "tar failed with exit code $LASTEXITCODE" }

Write-Host "Created $(Join-Path (Get-Location) $name)"
Write-Host "Upload:  scp $name root@YOUR_VPS_IP:/tmp/"
