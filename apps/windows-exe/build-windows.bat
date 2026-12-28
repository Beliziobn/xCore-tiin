@echo off
setlocal
cd /d "%~dp0"

echo === SIGRE Quessua Desktop 2.4.0 (Sigre Tech) ===
where node >nul 2>nul
if errorlevel 1 (
  echo Erro: Node.js nao encontrado. Instale o Node.js 20 LTS antes de continuar.
  exit /b 1
)

echo [1/3] A gerar o bundle autonomo (dist -> apps\windows-exe\app)...
pushd ..\..
call npm run native:sync
if errorlevel 1 (
  popd
  exit /b 1
)
popd

echo [2/3] A instalar dependencias Electron...
call npm install --no-audit --no-fund
if errorlevel 1 exit /b 1

echo [3/3] A compilar instalador oficial NSIS (asInvoker, sem auto-extracao temporaria)...
call npm run dist
if errorlevel 1 exit /b 1

echo.
echo Instalador gerado em: %~dp0dist\SIGRE-Quessua-Setup-2.4.0.exe
echo Dica: para reputacao imediata no Microsoft Defender/SmartScreen,
echo assine digitalmente com certificado Authenticode (variaveis CSC_LINK e CSC_KEY_PASSWORD).
pause
