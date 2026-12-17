@echo off
chcp 65001 >nul
title Omni-Grimoire - Compagnon JDR
cd /d "%~dp0"

set "EXE=%~dp0desktop\dist\Omni-Grimoire-win32-x64\Omni-Grimoire.exe"
if exist "%EXE%" (
    start "" "%EXE%"
    exit /b 0
)

echo.
echo   OMNI-GRIMOIRE - Compagnon JDR (fenêtre PC autonome)
echo   ===================================================
echo.

where node >nul 2>&1
if errorlevel 1 (
    echo   [X] Node.js est introuvable et l'executable autonome n'est pas encore compile.
    echo.
    echo   Installe Node.js depuis https://nodejs.org puis relance ce fichier.
    echo.
    pause
    exit /b 1
)

if not exist "node_modules\" (
    echo   Preparation du socle applicatif...
    call npm.cmd install --no-audit --no-fund
    if errorlevel 1 (
        echo   [X] L'installation racine a echoue.
        pause
        exit /b 1
    )
)

if not exist "www\index.html" (
    echo   Compilation de l'interface hors ligne...
    call npm.cmd run web:prepare
    if errorlevel 1 (
        echo   [X] La compilation a echoue.
        pause
        exit /b 1
    )
)

if not exist "desktop\node_modules\electron\dist\electron.exe" (
    echo   Installation de l'enveloppe fenetree autonome ^(une seule fois^)...
    call npm.cmd run desktop:install
    if errorlevel 1 (
        echo   [X] L'installation desktop a echoue.
        pause
        exit /b 1
    )
)

echo   Lancement d'Omni-Grimoire (donnees enregistrees localement dans %%APPDATA%%\Omni-Grimoire\data)...
call npm.cmd --prefix desktop start
if errorlevel 1 (
    echo.
    echo   [X] Le lancement a echoue.
    pause
    exit /b 1
)
