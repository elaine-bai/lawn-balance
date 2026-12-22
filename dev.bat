@echo off
setlocal
cd /d "%~dp0"

if not exist "node_modules" (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo Failed to install dependencies.
    pause
    exit /b 1
  )
)

rem Use a free port; never stop servers that are already running
set "PORT="
for /f %%p in ('node scripts\free-port.mjs 3100') do set "PORT=%%p"
if not defined PORT (
  echo Could not find a free port.
  pause
  exit /b 1
)

rem Each port gets its own build folder, so a second copy can't break the first
set "NEXT_DIST_DIR=.next-dev\%PORT%"
if exist "%NEXT_DIST_DIR%" (
  rmdir /s /q "%NEXT_DIST_DIR%"
)

rem Next.js adds build-folder paths to its tsconfig; keep those out of the shared one
if not exist "tsconfig.local.json" echo {"extends": "./tsconfig.json"}> "tsconfig.local.json"
set "NEXT_TSCONFIG_PATH=tsconfig.local.json"

echo Starting LawnBALANCE (DEV mode) on http://localhost:%PORT% ...
start "" cmd /c "timeout /t 3 /nobreak >nul && start http://localhost:%PORT%"
call npm run dev
