@echo off
setlocal
cd /d "%~dp0"
set "PY=%~dp0.venv\Scripts\python.exe"
set "PYW=%~dp0.venv\Scripts\pythonw.exe"
if exist "%PY%" goto run

echo Setting up PiHarbor - first run only, takes a minute...
where py >nul 2>nul && py -3 -m venv .venv
if not exist "%PY%" python -m venv .venv
if not exist "%PY%" goto nopython
"%PY%" -m pip install --disable-pip-version-check -q --upgrade pip
"%PY%" -m pip install --disable-pip-version-check -q -e .
if errorlevel 1 goto failed
echo Done.

:run
rem  run.bat            -> starts in the background and opens the PiHarbor window
rem  run.bat --console  -> runs in this console window (handy to see errors)
if /i "%~1"=="--console" goto console
start "" "%PYW%" -m piharbor %*
exit /b 0

:console
shift
"%PY%" -m piharbor %1 %2 %3 %4
exit /b %errorlevel%

:nopython
echo.
echo Couldn't create a Python environment.
echo Install Python 3.10 or newer from https://www.python.org/downloads/
echo (tick "Add python.exe to PATH" in the installer) and run this again.
pause
exit /b 1

:failed
echo.
echo Installing dependencies failed - see the messages above.
rmdir /s /q .venv
pause
exit /b 1
