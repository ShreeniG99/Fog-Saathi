@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 LTS from https://nodejs.org/ and open this launcher again.
  pause
  exit /b 1
)
node.exe -e "const [major,minor]=process.versions.node.split('.').map(Number); process.exit(major>22 || major===22 && minor>=13 ? 0 : 1)"
if errorlevel 1 (
  echo Please update Node.js to 22.13 or later and try again.
  pause
  exit /b 1
)
if not exist "dist\local.cjs" (
  echo Extract the entire ZIP before running this launcher.
  pause
  exit /b 1
)
echo Keep this window open while using FogSaathi. Press Ctrl+C to stop.
node.exe dist\local.cjs --open
if errorlevel 1 pause
