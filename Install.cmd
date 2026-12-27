@echo off
setlocal
powershell.exe -NoProfile -File "%~dp0native\install.ps1" %1
if errorlevel 1 echo Installation failed. Check Python and config.ini.
pause
