@echo off
setlocal
set "EXE=%~dp0dist\Omni-Grimoire-win32-x64\Omni-Grimoire.exe"
if exist "%EXE%" (
  start "" "%EXE%"
) else (
  call npm.cmd --prefix "%~dp0" start
)
