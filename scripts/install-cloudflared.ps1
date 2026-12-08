# cloudflared'ı sabit sürümle indirir ve SHA256 ile doğrular.
# Kullanım:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-cloudflared.ps1
# İndirilen dosya tools/cloudflared.exe olur (depo tarafından yok sayılır).
param(
  [string]$Destination = (Join-Path $PSScriptRoot '..\tools\cloudflared.exe')
)

$ErrorActionPreference = 'Stop'

$version = '2026.8.2'
$expectedSha256 = 'c29eee2b121f5436a642eed69fd9767da7e7b8c510fa50aaa130337f931357b5'
$url = "https://github.com/cloudflare/cloudflared/releases/download/$version/cloudflared-windows-amd64.exe"

New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Destination) | Out-Null

if (Test-Path $Destination) {
  $existing = (Get-FileHash -Algorithm SHA256 $Destination).Hash.ToLowerInvariant()
  if ($existing -eq $expectedSha256) {
    Write-Host "cloudflared $version zaten doğrulandı: $Destination"
    exit 0
  }
  Write-Host 'Mevcut cloudflared beklenen SHA256 ile eşleşmiyor; yeniden indirilecek.'
}

$download = "$Destination.download"
Write-Host "cloudflared $version indiriliyor: $url"
Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $download

$actualSha256 = (Get-FileHash -Algorithm SHA256 $download).Hash.ToLowerInvariant()
if ($actualSha256 -ne $expectedSha256) {
  throw "SHA256 uyuşmuyor. Beklenen: $expectedSha256, gelen: $actualSha256. İndirilen dosya: $download"
}

Move-Item -Force $download $Destination
& $Destination --version
Write-Host "cloudflared $version doğrulandı: $Destination"
