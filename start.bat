@echo off
setlocal EnableExtensions EnableDelayedExpansion
title CRODS STUDIO

rem ============================================================
rem  CRODS STUDIO - one-click launcher (auto install & build)
rem  - Installs node_modules automatically if missing
rem  - Builds dist/ automatically if missing or outdated
rem  - Starts the local studio server on port 3005
rem  - Opens the studio in a clean app window (Chrome / Edge)
rem ============================================================

set "PORT=3005"
set "APPDIR=%~dp0"
cd /d "%APPDIR%"

echo ============================================================
echo    CRODS STUDIO  -  local studio
echo ============================================================
echo.

rem ---------- already running? ----------
call :HealthCheck
if not errorlevel 1 (
  echo [OK]   Server is already running on port %PORT%.
  goto :open
)

rem ---------- verify Node.js ----------
where node >nul 2>&1
if errorlevel 1 (
  echo [ERR]  Node.js is not installed or not in PATH.
  echo        Install Node.js 22+ from https://nodejs.org/ and retry.
  echo.
  pause
  exit /b 1
)

rem ---------- auto-install dependencies ----------
if not exist "%APPDIR%node_modules" (
  echo [..]   node_modules not found. Running npm install ...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo [ERR]  npm install failed. Check your internet connection and retry.
    echo.
    pause
    exit /b 1
  )
  echo [OK]   Dependencies installed.
  echo.
)

rem ---------- auto-build dist/ if missing or outdated ----------
call :CheckNeedsBuild
if not errorlevel 1 (
  echo [..]   Building frontend bundle ^(npm run build^) ...
  call npm run build
  if errorlevel 1 (
    echo.
    echo [ERR]  npm run build failed. See errors above.
    echo.
    pause
    exit /b 1
  )
  echo [OK]   Build complete.
  echo.
)

rem ---------- pick a TypeScript runner ----------
set "NODEMAJOR=0"
for /f "delims=" %%v in ('powershell -NoProfile -Command "try{(node --version).TrimStart('v').Split('.')[0]}catch{'0'}" 2^>nul') do set "NODEMAJOR=%%v"

set "RUNNER="
if %NODEMAJOR% GEQ 23 set "RUNNER=node ""%APPDIR%server.ts"""
if %NODEMAJOR% EQU 22 set "RUNNER=node --experimental-strip-types ""%APPDIR%server.ts"""

if not defined RUNNER (
  if exist "%APPDIR%node_modules\.bin\tsx.cmd" (
    set "RUNNER=""%APPDIR%node_modules\.bin\tsx.cmd"" ""%APPDIR%server.ts"""
  ) else (
    echo [ERR]  Node.js 22+ or a local tsx install is required.
    echo.
    pause
    exit /b 1
  )
)

rem ---------- choose runtime mode ----------
set "RUNMODE=development"
if exist "%APPDIR%dist\index.html" set "RUNMODE=production"

rem ---------- start the server hidden ----------
if not exist "%APPDIR%data" mkdir "%APPDIR%data"
echo [..]   Starting server on port %PORT% ^(%RUNMODE%^) ...
start "CRODS STUDIO server" /min cmd /c "set PORT=%PORT%&& set NODE_ENV=%RUNMODE%&& %RUNNER% >> ""%APPDIR%data\server.log"" 2>&1 <nul"

rem ---------- wait for it ----------
set /a TRIES=0
:waitloop
call :HealthCheck
if not errorlevel 1 goto :ready
set /a TRIES+=1
if !TRIES! GEQ 50 goto :failed
ping -n 2 127.0.0.1 >nul
goto :waitloop

:ready
echo [OK]   Server is up:  http://localhost:%PORT%/
echo.

:open
echo [..]   Opening the studio in an app window...

set "APPURL=http://localhost:%PORT%/"
set "BROWSER="

if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "BROWSER=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe" set "BROWSER=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
if not defined BROWSER if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not defined BROWSER if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"

if defined BROWSER (
  start "" "%BROWSER%" --app=%APPURL% --new-window
) else (
  echo [!!]   Chrome/Edge not found - using the default browser ^(tabs visible^).
  start "" "%APPURL%"
)

echo.
echo [OK]   CRODS STUDIO is ready. You can close this window.
ping -n 4 127.0.0.1 >nul
exit /b 0

:failed
echo.
echo [ERR]  The server did not answer on port %PORT% in time.
echo        Last log lines:
echo ------------------------------------------------------------
if exist "%APPDIR%data\server.log" powershell -NoProfile -Command "Get-Content -Path '%APPDIR%data\server.log' -Tail 25"
echo ------------------------------------------------------------
echo.
pause
exit /b 1

rem ---------- helpers ----------
:HealthCheck
powershell -NoProfile -Command "try{ if((Invoke-WebRequest -Uri 'http://localhost:%PORT%/api/health' -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200){exit 0} }catch{}; exit 1" >nul 2>&1
exit /b %ERRORLEVEL%

:CheckNeedsBuild
rem Returns exit code 0 when dist\index.html is missing or older than source files
powershell -NoProfile -Command "$dist = Join-Path (Get-Location) 'dist\index.html'; if (-not (Test-Path $dist)) { exit 0 }; $dtime = (Get-Item $dist).LastWriteTimeUtc; $paths = @('index.html','package.json','vite.config.ts'); foreach ($p in $paths) { $fp = Join-Path (Get-Location) $p; if ((Test-Path $fp) -and ((Get-Item $fp).LastWriteTimeUtc -gt $dtime)) { exit 0 } }; $src = Join-Path (Get-Location) 'src'; if (Test-Path $src) { $newer = Get-ChildItem -Path $src -Recurse -File | Where-Object { $_.LastWriteTimeUtc -gt $dtime } | Select-Object -First 1; if ($newer) { exit 0 } }; exit 1" >nul 2>&1
exit /b %ERRORLEVEL%
