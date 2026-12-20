@echo off
title Our Trade Link - Shop Server
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Node.js is not installed on this computer.
  echo   Download the LTS version from https://nodejs.org , install it, then double-click this file again.
  echo.
  pause
  exit /b 1
)

echo.
echo   Starting Our Trade Link...  Keep this window open while the shop is working.
echo   To stop the server, close this window or press Ctrl+C.

node server.js --open

echo.
pause
