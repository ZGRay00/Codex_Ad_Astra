@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "TOOL=%~dp0bin\codex-prism.cjs"
pushd "%SystemRoot%\System32" || exit /b 1
set "NoDefaultCurrentDirectoryInExePath=1"
node.exe "%TOOL%" check
set "RC=%errorlevel%"
popd
pause
exit /b %RC%
