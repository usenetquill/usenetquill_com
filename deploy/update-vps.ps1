# Pushes the current code to usenetquill.com and restarts it. Keeps the server's .env and data.
#   powershell -ExecutionPolicy Bypass -File deploy\update-vps.ps1      (run inside the app folder)
$ErrorActionPreference = 'Stop'
# Server address and SSH key come from deploy\vps.local.ps1, which is not in git. Example:
#   $VpsHost = 'user@your.server.ip'
#   $VpsKey  = Join-Path $env:USERPROFILE '.ssh\your_key'
$local = Join-Path $PSScriptRoot 'vps.local.ps1'
if (-not (Test-Path $local)) { throw "Create $local with `$VpsHost and `$VpsKey first" }
. $local
$ssh = @('-i', $VpsKey, '-o', 'IdentitiesOnly=yes')
Set-Location (Join-Path $PSScriptRoot '..')
& (Join-Path $PSScriptRoot 'package.ps1')
scp @ssh netquill-release.tar.gz "${VpsHost}:/tmp/netquill-release.tar.gz"
if ($LASTEXITCODE -ne 0) { throw 'Upload failed' }
scp @ssh deploy/install-remote.sh "${VpsHost}:/tmp/nq-install.sh"
ssh @ssh $VpsHost 'bash /tmp/nq-install.sh; rc=$?; rm -f /tmp/nq-install.sh; exit $rc'
if ($LASTEXITCODE -ne 0) { throw 'Remote update failed' }
Remove-Item netquill-release.tar.gz -Confirm:$false
Write-Host 'Live at https://usenetquill.com'
