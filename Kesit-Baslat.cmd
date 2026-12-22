@echo off
setlocal
cd /d "%~dp0"
if not DEFINED KESIT_SILENT (
  set KESIT_SILENT=1
  start "" /min cmd /c "%~f0"
  exit /b 0
)
wscript //nologo "%~dp0Kesit.vbs"
exit /b 0
