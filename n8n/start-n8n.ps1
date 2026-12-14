# Starts n8n@1.76.1 cleanly on Windows (even if system Node.js is v24/v26).
# Usage from project root:  powershell -ExecutionPolicy Bypass -File .\n8n\start-n8n.ps1
$ErrorActionPreference = 'Stop'

$nodeMajor = 0
try {
  $ver = (& node -v).Trim()
  if ($ver -match '^v(\d+)\.') { $nodeMajor = [int]$Matches[1] }
} catch { }

if ($nodeMajor -ge 18 -and $nodeMajor -le 22) {
  Write-Host "Using system Node $ver to launch n8n@1.76.1..." -ForegroundColor Green
  npx n8n@1.76.1
  exit $LASTEXITCODE
}

$dir = Join-Path $env:USERPROFILE 'node22'
$node22 = Join-Path $dir 'node-v22.14.0-win-x64\node.exe'
$npm22  = Join-Path $dir 'node-v22.14.0-win-x64\npm.cmd'

if (!(Test-Path $node22)) {
  Write-Host "System Node is v$nodeMajor (n8n requires Node 18-22). Downloading portable Node v22.14.0 LTS..." -ForegroundColor Yellow
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $zip = Join-Path $dir 'node22.zip'
  curl.exe -sSL 'https://nodejs.org/dist/v22.14.0/node-v22.14.0-win-x64.zip' -o $zip
  tar -xf $zip -C $dir
  Remove-Item $zip -Force
}

$npxRoot = Join-Path $env:LOCALAPPDATA 'npm-cache\_npx'
$n8nBin = Get-ChildItem $npxRoot -Filter 'n8n' -Recurse -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -match 'node_modules\\n8n\\bin\\n8n$' } |
  Select-Object -First 1 -ExpandProperty FullName

if ($n8nBin) {
  Write-Host "Launching cached n8n@1.76.1 with Node v22.14.0..." -ForegroundColor Green
  & $node22 $n8nBin
} else {
  Write-Host "Installing and launching n8n@1.76.1 with Node v22.14.0..." -ForegroundColor Green
  $env:PATH = (Split-Path $node22) + ';' + $env:PATH
  & $npm22 exec --yes n8n@1.76.1
}
