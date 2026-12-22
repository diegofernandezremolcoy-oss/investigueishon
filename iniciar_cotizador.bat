@echo off
cd /d "%~dp0"
echo Iniciando Cotizador Chile (Ropa, Calzado y Retail) en http://localhost:3456 ...
start "" "http://localhost:3456"
node server.mjs
