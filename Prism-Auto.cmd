@echo off
setlocal
cd /d "%~dp0" || exit /b 1
set "NODE_OPTIONS="
set "NODE_PATH="
echo [1] Resume   [2] Pause until next launch or login   [3] Uninstall   [4] Health
echo [5] Repair managed shortcuts   [6] Restore native UI and pause
"%SystemRoot%\System32\choice.exe" /c 123456 /n /m "Choose 1-6: "
set "action="
if "%errorlevel%"=="1" set "action=resume"
if "%errorlevel%"=="2" set "action=pause"
if "%errorlevel%"=="3" set "action=uninstall"
if "%errorlevel%"=="4" set "action=status"
if "%errorlevel%"=="5" set "action=repair"
if "%errorlevel%"=="6" set "action=native"
if not defined action exit /b 1
"%ProgramFiles%\nodejs\node.exe" bin\auto.cjs %action%
set "rc=%errorlevel%"
pause
exit /b %rc%
