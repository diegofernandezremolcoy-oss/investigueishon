@echo off
cd /d "%~dp0"
echo Iniciando Hub Visual de Proyectos en http://127.0.0.1:4321 ...
start "" "http://127.0.0.1:4321"
node hub\hub_server.mjs
