@echo off
title Student Daily Expense & Father Support Tracker
cd /d "%~dp0"
echo ============================================================
echo   🎓 Engineering Student Daily Expense & Support Tracker
echo   📁 Local SQLite Database (100%% Free & Permanent)
echo   💬 WhatsApp Integration + Web Analytics Dashboard
echo ============================================================
echo.
echo [1/2] Checking dependencies...
if not exist "node_modules" (
  echo Installing dependencies...
  npm install
)
echo.
echo [2/2] Launching server on http://localhost:3000 ...
echo Scan the WhatsApp QR code in the terminal or on the web page.
echo.
start http://localhost:3000
node server.js
pause
