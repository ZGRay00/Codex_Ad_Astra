@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "NODE_OPTIONS="
set "NODE_PATH="
"%ProgramFiles%\nodejs\node.exe" bin\auto.cjs uninstall
set "rc=%errorlevel%"
pause
exit /b %rc%
