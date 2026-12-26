$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
Set-Location $RepoRoot

Write-Host "[1/3] Bundling 100% offline UI..." -ForegroundColor Cyan
python scripts/build_bundle.py

New-Item -ItemType Directory -Force -Path "dist/payload" | Out-Null

Write-Host "[2/3] Compiling 64-bit Sukun.exe daemon (MinGW-w64)..." -ForegroundColor Cyan
Push-Location "src/windows"
windres sukun.rc -O coff -o "../../dist/sukun_res.o"
gcc -O2 -Wall -Wextra -municode -mwindows sukun_daemon.c "../../dist/sukun_res.o" `
    -o "../../dist/payload/Sukun.exe" `
    -lws2_32 -lshell32 -lcrypt32 -lgdi32 -ladvapi32 -luser32 -s
Pop-Location

Write-Host "[3/3] Packaging Sukun-Setup.exe installer (NSIS)..." -ForegroundColor Cyan
Push-Location "installer"
makensis sukun.nsi
Pop-Location

Write-Host "Done! Installer ready at dist/Sukun-Setup.exe" -ForegroundColor Green
