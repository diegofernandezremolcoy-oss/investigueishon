@echo off
cd /d "%~dp0"
echo Iniciando Panel Diario de Ofertas Steam en http://localhost:8765 ...
start "" "http://localhost:8765"
python server.py
