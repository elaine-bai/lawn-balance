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
for /f %%p in ('node scripts\free-port.mjs 3500') do set "PORT=%%p"
if not defined PORT (
  echo Could not find a free port.
  pause
  exit /b 1
)

rem Each port gets its own build folder, so a second copy can't break the first
set "NEXT_DIST_DIR=.next\prod-%PORT%"
if exist "%NEXT_DIST_DIR%" (
  rmdir /s /q "%NEXT_DIST_DIR%"
)

rem Next.js adds build-folder paths to its tsconfig; keep those out of the shared one
if not exist "tsconfig.local.json" echo {"extends": "./tsconfig.json"}> "tsconfig.local.json"
set "NEXT_TSCONFIG_PATH=tsconfig.local.json"

echo Building LawnBALANCE (PRODUCTION mode)...
call npm run build
if errorlevel 1 (
  echo Production build failed.
  pause
  exit /b 1
)

echo Starting LawnBALANCE (PRODUCTION mode) on http://localhost:%PORT% ...
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:%PORT%"
call npm run start
if errorlevel 1 pause
