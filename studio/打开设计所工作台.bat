@echo off
rem Studio Workbench launcher for Windows (not verified on a real Windows machine).
setlocal
cd /d "%~dp0"
set "SW="
for /d %%D in (*) do if exist "%%D\scripts\windows\studio.ps1" set "SW=%%D\scripts\windows\studio.ps1"
if not defined SW (
  echo Program folder not found. Keep this file next to the program folder.
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%SW%" start
if errorlevel 1 pause
endlocal
