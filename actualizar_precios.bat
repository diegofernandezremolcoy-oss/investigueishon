@echo off
cd /d "%~dp0"
python update_deals.py
if %ERRORLEVEL% NEQ 0 (
    echo Error al actualizar las ofertas de Steam.
    exit /b %ERRORLEVEL%
)
