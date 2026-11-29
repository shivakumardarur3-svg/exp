' run-background.vbs - Runs Expense Tracker silently in the background
Set FSO = CreateObject("Scripting.FileSystemObject")
strPath = FSO.GetParentFolderName(WScript.ScriptFullName)

Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = strPath
WshShell.Run "node """ & strPath & "\server.js""", 0, False
