param()

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$source = Join-Path $projectRoot 'release\win-unpacked'
$manifest = Get-Content -LiteralPath (Join-Path $projectRoot 'package.json') -Raw | ConvertFrom-Json
$releaseVersion = [string]$manifest.version
if ($releaseVersion -notmatch '^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$') {
  throw 'package.json contains an invalid version'
}
$destination = Join-Path $projectRoot "release\LlamaDeck-$releaseVersion-win-x64-portable.zip"

if (-not (Test-Path -LiteralPath (Join-Path $source 'LlamaDeck.exe'))) {
  throw "Missing packaged application: $source\\LlamaDeck.exe"
}

if (Test-Path -LiteralPath $destination) {
  Remove-Item -LiteralPath $destination -Force
}

Get-ChildItem -LiteralPath $source | Compress-Archive -DestinationPath $destination -Force
Write-Host "Created $destination"
