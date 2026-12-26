@echo off
title Scholarship Finder Server
cd /d "%~dp0"

echo.
echo ====================================================
echo   Starting Scholarship Finder...
echo   Keep this window open while using the website.
echo ====================================================
echo.

where python >nul 2>&1
if %errorlevel% neq 0 (
    echo [ERROR] Python was not found in PATH.
    echo Please install Python 3.10+ from https://www.python.org/downloads/
    echo Make sure to check "Add Python to PATH" during installation.
    pause
    exit /b 1
)

start "" cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:8000"
python app.py
pause
