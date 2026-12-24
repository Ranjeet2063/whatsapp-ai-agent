@echo off
title WhatsApp AI Agent - 1-Click Launcher
cd /d "%~dp0"
set "PATH=D:\tools\node;%PATH%"

echo ==================================================
echo   WhatsApp AI Agent - Starting Live Console...
echo ==================================================

if not exist "node_modules" (
  echo Installing dependencies first time...
  call npm.cmd install
)

if not exist "dist\server.js" (
  echo Building project...
  call npm.cmd run build
)

echo Opening http://localhost:3000 in your browser...
start "" "http://localhost:3000"
node dist\server.js
pause
