@echo off
setlocal
cd /d "%~dp0" || exit /b 1
if exist ".daemon.pid" (
  echo Prism lock exists. Do not launch twice. See README.md.
  pause
  exit /b 1
)
echo Codex Prism Local - press Ctrl+C here to stop the daemon.
node bin\codex-prism.cjs daemon --no-restart-conflict
if errorlevel 1 (
  echo Prism did not start normally. Check the message above.
  pause
  exit /b 1
)
