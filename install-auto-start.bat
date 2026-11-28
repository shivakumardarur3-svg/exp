@echo off
title Setup 24/7 Auto Start
cd /d "%~dp0"
echo ============================================================
echo   Setting up 24/7 Silent Auto-Start on Windows Boot
echo ============================================================
echo.
set "STARTUP_FOLDER=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "TARGET_SCRIPT=%~dp0run-background.vbs"

echo Set oWS = WScript.CreateObject("WScript.Shell") > CreateShortcut.vbs
echo sLinkFile = "%STARTUP_FOLDER%\StudentExpenseTracker.lnk" >> CreateShortcut.vbs
echo Set oLink = oWS.CreateShortcut(sLinkFile) >> CreateShortcut.vbs
echo oLink.TargetPath = "wscript.exe" >> CreateShortcut.vbs
echo oLink.Arguments = """%TARGET_SCRIPT%""" >> CreateShortcut.vbs
echo oLink.WorkingDirectory = "%~dp0" >> CreateShortcut.vbs
echo oLink.Save >> CreateShortcut.vbs
cscript //nologo CreateShortcut.vbs
del CreateShortcut.vbs

echo.
echo ============================================================
echo [SUCCESS] 24/7 Auto-Start Installed!
echo The tracker will now run silently in the background
echo every time your computer starts.
echo ============================================================
echo.
pause
