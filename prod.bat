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

echo Stopping any existing server on port 3000...
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }"

if exist ".next" (
  rmdir /s /q ".next"
)

echo Building LawnBALANCE (PRODUCTION mode)...
call npm run build
if errorlevel 1 (
  echo Production build failed.
  pause
  exit /b 1
)

echo Starting LawnBALANCE (PRODUCTION mode) on http://localhost:3000 ...
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3000"
call npm run start
