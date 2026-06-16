@echo off
REM ====================================================================
REM  Emissor de NFS-e - Inicializador
REM  Da um duplo clique neste arquivo para abrir o sistema.
REM  Ele instala automaticamente o que estiver faltando (Node.js,
REM  dependencias e o navegador da automacao) e abre o sistema.
REM ====================================================================
title Emissor de NFS-e
cd /d "%~dp0"

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\iniciar.ps1"

REM Mantem a janela aberta caso ocorra algum erro durante a inicializacao.
if %errorlevel% neq 0 (
  echo.
  echo Ocorreu um problema na inicializacao. Veja a mensagem acima.
  pause
)
