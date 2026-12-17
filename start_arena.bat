@echo off
cd /d "%~dp0"
echo Starting Astra Yug...
echo.
echo The development server will start in a moment.
echo Open the address it prints in your browser. Close this window to stop.
echo.
npm run dev -- --host 127.0.0.1
