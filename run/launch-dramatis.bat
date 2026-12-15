@echo off
setlocal
title Dramatis - Lanceur Tout-en-Un
chcp 65001 >nul

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0launch-dramatis.ps1" %*
set "EC=%ERRORLEVEL%"

if %EC% neq 0 (
    echo.
    pause
)
exit /b %EC%
