@echo off
rem Kora Learning installer for Windows: double-click to run. No admin rights needed.
if exist "%~dp0install-kora.ps1" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-kora.ps1"
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://koramind.space/install.ps1 | iex"
)
echo.
pause
