@echo off
setlocal
REM Launches the already-built RetailPOS Electron app without needing npm.
REM Run "npm run build" once after editing source code to refresh dist/ and dist-electron/.
set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\" set "APP_DIR=%APP_DIR:~0,-1%"
set ELECTRON_RUN_AS_NODE=
start "" "%APP_DIR%\node_modules\electron\dist\electron.exe" "%APP_DIR%"
endlocal
