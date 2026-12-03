# One-click Windows build: installs dependencies, runs checks, builds the NSIS installer.
# Usage (PowerShell, in the project folder):  .\scripts\build-windows.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host 'Node.js not found. Install it first:  winget install OpenJS.NodeJS.LTS   (then reopen PowerShell)' -ForegroundColor Red
  exit 1
}
$major = [int]((node -v).TrimStart('v').Split('.')[0])
if ($major -lt 22) {
  Write-Host "Node $(node -v) is too old, need >= 22. Run:  winget upgrade OpenJS.NodeJS.LTS" -ForegroundColor Red
  exit 1
}

npm ci
if ($LASTEXITCODE) { exit $LASTEXITCODE }
npm run typecheck
if ($LASTEXITCODE) { exit $LASTEXITCODE }
npm test
if ($LASTEXITCODE) { exit $LASTEXITCODE }
npm run dist:win
if ($LASTEXITCODE) {
  Write-Host 'Build failed. If you saw "Cannot create symbolic link", run PowerShell as Administrator or enable Windows Developer Mode, then retry.' -ForegroundColor Yellow
  exit $LASTEXITCODE
}

$exe = Get-ChildItem release\QuotaGlass-Setup-*.exe | Select-Object -First 1
Write-Host ''
Write-Host "Done: $($exe.FullName)" -ForegroundColor Green
Write-Host 'Double-click it to install (SmartScreen: More info -> Run anyway, the installer is unsigned).'
