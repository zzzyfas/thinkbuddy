@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 or later to run the classroom server.
  pause
  exit /b 1
)
node scripts\dev.mjs --lan
pause
