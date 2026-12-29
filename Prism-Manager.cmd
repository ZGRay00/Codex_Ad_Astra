@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "NODE_OPTIONS="
set "NODE_PATH="
set "NoDefaultCurrentDirectoryInExePath=1"
pushd "%SystemRoot%\System32" || exit /b 1
echo.
echo   AD ASTRA  /  v1.0.1    -    Current Windows user
echo   1 Install     2 Diagnose      3 Export settings     4 Import settings
echo   5 Update / rollback from external copy   6 Uninstall   7 Shortcuts / pause   0 Exit
"%SystemRoot%\System32\choice.exe" /c 01234567 /n /m "Choose: "
set "n=%errorlevel%"
if "%n%"=="1" exit /b 0
if "%n%"=="2" goto install
if "%n%"=="6" goto maintain
if "%n%"=="7" goto uninstall
if "%n%"=="8" goto auto
set "action="
if "%n%"=="3" set "action=diagnose"
if "%n%"=="4" set "action=export"
if "%n%"=="5" set "action=import"
if not defined action exit /b 1
"%ProgramFiles%\nodejs\node.exe" "%~dp0bin\manager.cjs" %action%
set "rc=%errorlevel%"
popd
pause
exit /b %rc%
:install
popd
"%~dp0Install-Prism.cmd"
:maintain
popd
"%~dp0Maintain-Prism.cmd"
:uninstall
popd
"%~dp0Uninstall-Prism.cmd"
:auto
popd
"%~dp0Prism-Auto.cmd"
