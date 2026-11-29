@echo off
title Reset WhatsApp QR Session
cd /d "%~dp0"
echo ============================================================
echo   Clearing WhatsApp Session & Generating Fresh QR Code...
echo ============================================================
echo.

echo [1/3] Stopping background tracker...
powershell -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*server.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Host 'Stopped Process ID:' $_.ProcessId }"

echo [2/3] Removing old WhatsApp credentials in auth_info_baileys...
if exist "auth_info_baileys" (
  rmdir /s /q "auth_info_baileys"
)
mkdir "auth_info_baileys"

echo [3/3] Launching server with fresh QR code in terminal and web...
echo.
start http://localhost:3000
node server.js
pause
