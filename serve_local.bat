@echo off
rem Batch wrapper to run the PowerShell serve script (passes optional port)
set SCRIPT_DIR=%~dp0
powershell -NoProfile -ExecutionPolicy Bypass -File "%SCRIPT_DIR%serve_local.ps1" %1
