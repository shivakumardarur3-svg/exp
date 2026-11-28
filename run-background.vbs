' run-background.vbs - Runs the Expense Tracker silently in background with no terminal window
Set WshShell = CreateObject("WScript.Shell")
strPath = WshShell.CurrentDirectory
WshShell.Run "node """ & strPath & "\server.js""", 0, False
