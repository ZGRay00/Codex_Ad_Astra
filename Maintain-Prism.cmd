@echo off
setlocal EnableExtensions DisableDelayedExpansion
set "TOOL=%~dp0prism_maintenance.py"
pushd "%SystemRoot%\System32" || exit /b 1
set "NoDefaultCurrentDirectoryInExePath=1"
set "PYLAUNCHER_ALLOW_INSTALL="
set "PYLAUNCHER_ALWAYS_INSTALL="
set "PYTHON_MANAGER_AUTOMATIC_INSTALL=0"
py.exe -3 -I -B -c "import sys; sys.exit(sys.version_info[:2] < (3,10))" >nul 2>&1
if not errorlevel 1 goto launcher
python.exe -I -B -c "import sys; sys.exit(sys.version_info[:2] < (3,10))" >nul 2>&1
if not errorlevel 1 goto python
echo Python 3.10+ required. Please install Python and enable py.exe or python.exe.
set "RC=1"
goto done
:launcher
py.exe -3 -I -B "%TOOL%" menu
set "RC=%errorlevel%"
goto done
:python
python.exe -I -B "%TOOL%" menu
set "RC=%errorlevel%"
:done
popd
pause
exit /b %RC%
