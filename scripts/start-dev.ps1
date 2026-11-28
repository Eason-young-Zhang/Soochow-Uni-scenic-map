Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$serverDir = Join-Path $root "server"

if (-not (Test-Path $serverDir)) {
  throw "Dev server directory not found: $serverDir"
}

Push-Location $serverDir
try {
  $env:HOST = "0.0.0.0"
  $env:PORT = "3300"
  $env:DB_PATH = "./data/app.db"
  Write-Host "[DEV] Starting from $serverDir on http://localhost:3300"
  npm run dev
}
finally {
  Pop-Location
}
