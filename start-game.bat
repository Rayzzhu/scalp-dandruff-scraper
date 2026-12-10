@echo off
cd /d "%~dp0"
echo Starting Scalp Dandruff Scraper at http://127.0.0.1:5173 ...
start "" /min cmd /c "timeout /t 2 /nobreak >nul & start http://127.0.0.1:5173"
node server.mjs
