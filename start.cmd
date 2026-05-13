@echo off
cd /d "%~dp0"
echo ========================================
echo   Keil C51 Build Dashboard
echo ========================================
echo.
start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 1; Start-Process 'http://localhost:3457'"
node server.js
pause
