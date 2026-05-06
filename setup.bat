@echo off
setlocal EnableDelayedExpansion
title Google Home Controller - Setup

echo.
echo  Google Home Controller - Setup
echo  ================================
echo.

REM ── Check Node.js ────────────────────────────────────────────────────────────
node --version >nul 2>&1
if %errorlevel% neq 0 (
  echo  ERROR: Node.js is not installed.
  echo  Download it from: https://nodejs.org
  echo.
  pause
  exit /b 1
)
for /f "tokens=*" %%v in ('node --version') do set NODE_VER=%%v
echo  Node.js !NODE_VER! detected.
echo.

REM ── Create .env if missing ───────────────────────────────────────────────────
if not exist ".env" (
  echo  No .env file found. Creating from template...
  copy .env.example .env >nul
  echo  .env created.
  echo.
  echo  You must fill in these values before the app will work:
  echo    GOOGLE_CLIENT_ID
  echo    GOOGLE_CLIENT_SECRET
  echo    GOOGLE_PROJECT_ID
  echo.
  set /p openenv=" Open .env in Notepad now? [Y/N]: "
  if /i "!openenv!"=="Y" (
    notepad .env
    echo.
    echo  Save the file, then re-run setup.bat.
    pause
    exit /b 0
  )
  echo.
  echo  Edit .env manually, then re-run setup.bat.
  pause
  exit /b 0
)
echo  .env found.
echo.

REM ── npm install ──────────────────────────────────────────────────────────────
echo  Installing dependencies...
call npm install
if %errorlevel% neq 0 (
  echo.
  echo  ERROR: npm install failed. Make sure Node.js is installed correctly.
  pause
  exit /b 1
)
echo.
echo  Dependencies installed.
echo.

REM ── Choose run mode ──────────────────────────────────────────────────────────
echo  How would you like to run the app?
echo.
echo   [1] Start now  (runs in this window, stops when closed)
echo   [2] Install as Windows service  (auto-starts on boot, needs Admin)
echo   [3] Exit
echo.
set /p choice=" Choice [1/2/3]: "

if "%choice%"=="1" (
  echo.
  echo  Starting server...
  echo  Open http://localhost:3000 in your browser.
  echo  Press Ctrl+C to stop.
  echo.
  node server.js
  goto :eof
)

if "%choice%"=="2" (
  echo.
  echo  Installing Windows service...
  echo  If a UAC prompt appears, click Yes.
  echo.
  REM Re-launch this step as Administrator
  net session >nul 2>&1
  if %errorlevel% neq 0 (
    echo  Requesting Administrator privileges...
    powershell -Command "Start-Process cmd -ArgumentList '/c cd /d %CD% && node service-install.js && pause' -Verb RunAs"
  ) else (
    node service-install.js
    echo.
    echo  Service installed. Open http://localhost:3000 in your browser.
    pause
  )
  goto :eof
)

echo  Exiting.
