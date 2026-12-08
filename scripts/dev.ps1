$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host 'Ortak paket derleniyor...'
npm run build:shared
if ($LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}

Start-Process powershell -ArgumentList @(
  '-NoExit',
  '-Command',
  "Set-Location '$root'; npm run dev -w @tiktok-gift-counter/server"
)

Start-Process powershell -ArgumentList @(
  '-NoExit',
  '-Command',
  "Set-Location '$root'; npm run dev -w @tiktok-gift-counter/admin"
)

Start-Process powershell -ArgumentList @(
  '-NoExit',
  '-Command',
  "Set-Location '$root'; npm run dev -w @tiktok-gift-counter/overlay"
)

Write-Host ''
Write-Host 'Admin paneli:  http://127.0.0.1:5173'
Write-Host 'Overlay (dev):  http://127.0.0.1:5174/?token=<token>'
Write-Host 'Token, admin panelindeki Overlay kartında gösterilir.'
Write-Host 'Sunucu API:     http://127.0.0.1:8787'
