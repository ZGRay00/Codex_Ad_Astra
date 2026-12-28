@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "NODE_OPTIONS="
set "NODE_PATH="
"%ProgramFiles%\nodejs\node.exe" bin\auto.cjs install
set "rc=%errorlevel%"
if not "%rc%"=="0" echo Installation incomplete. See README.md. Node.js 24 x64 must be installed in Program Files.
pause
exit /b %rc%
