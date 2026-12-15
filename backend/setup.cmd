@echo off
rem FlexPass: setup this computer once (PostgreSQL, cloudflared, database, site build). See BACKEND.md
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" %*
pause
