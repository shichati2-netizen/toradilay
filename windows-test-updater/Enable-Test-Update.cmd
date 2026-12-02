@echo off
setlocal
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -STA -ExecutionPolicy Bypass -File "%~dp0Enable-Test-Update.ps1"
set "update_exit=%errorlevel%"
pause
exit /b %update_exit%
