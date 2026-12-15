@echo off
setlocal
title Dramatis - Assistant d'Installation Windows
chcp 65001 >nul

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-dramatis.ps1" %*
set "EC=%ERRORLEVEL%"

echo.
pause
exit /b %EC%
