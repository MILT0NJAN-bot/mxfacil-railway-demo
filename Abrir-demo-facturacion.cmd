@echo off
cd /d "%~dp0"
call npm --prefix backend run facturacion:demo -- %*
if errorlevel 1 pause
