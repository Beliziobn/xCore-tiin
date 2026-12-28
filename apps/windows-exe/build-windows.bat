@echo off
setlocal
cd /d "%~dp0"

echo === SIGRE Quessua Desktop (Windows EXE) ===
where node >nul 2>nul
if errorlevel 1 (
  echo Erro: Node.js nao encontrado. Instale o Node.js 20 LTS antes de continuar.
  exit /b 1
)

echo A instalar dependencias Electron...
call npm install
if errorlevel 1 exit /b 1

echo A compilar instalador NSIS e versao portavel...
call npm run dist
if errorlevel 1 exit /b 1

echo.
echo Executaveis gerados em: %~dp0dist\
echo - SIGRE-Quessua-Setup.exe (Instalador)
echo - SIGRE-Quessua-Portable.exe (Portavel)
pause
