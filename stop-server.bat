@echo off
title Stop Student Expense Tracker
echo ============================================================
echo   Stopping Student Expense Tracker Background Service
echo ============================================================
echo.
powershell -Command "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*server.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force; Write-Host 'Stopped Process ID:' $_.ProcessId }"
echo.
echo Expense Tracker has been stopped.
pause
