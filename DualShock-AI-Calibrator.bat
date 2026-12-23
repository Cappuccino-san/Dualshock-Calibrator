@echo off
setlocal enabledelayedexpansion
title DualShock AI Calibrator

set "ROOT=%~dp0"
set "DIAG_DIR=%ROOT%diagnostics"
set "DATA_DIR=%ROOT%data\profiles"
set "COMPANION=%ROOT%apps\companion"
set "PY=%COMPANION%\.venv\Scripts\python.exe"
set "APP_URL=http://localhost:4173"

:menu
cls
echo ============================================================
echo   DualShock AI Calibrator v1.1 - Control Center
echo ============================================================
echo.
echo   [1] Open Calibrator App      (Chrome + DS4 / DualSense WebHID)
echo   [2] Start Companion Tray GUI (System-Tray + Auto Game Profiles)
echo   [3] Start Companion CLI      (ViGEmBus Virtual X360)
echo   [4] Start Companion Dry-Run  (Telemetry Only)
echo   [5] Stop Background Web Server
echo   [Q] Quit
echo.
set "CHOICE="
set /p "CHOICE=Select option [default 1]: "
if "%CHOICE%"=="" set "CHOICE=1"

if /I "%CHOICE%"=="1" goto :launch_web
if /I "%CHOICE%"=="2" goto :launch_companion_tray
if /I "%CHOICE%"=="3" goto :launch_companion_live
if /I "%CHOICE%"=="4" goto :launch_companion_dry
if /I "%CHOICE%"=="5" goto :stop_server
if /I "%CHOICE%"=="Q" exit /b 0
goto :menu

:launch_web
echo.
cd /d "%ROOT%"
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri '%APP_URL%' -UseBasicParsing -TimeoutSec 1; exit 0 } catch { exit 1 }"
if !errorlevel!==0 (
    echo [OK] Calibrator v1.1 already running on %APP_URL%
    goto :open_browser
)

echo [INFO] Starting DualShock AI Calibrator v1.1...
start "DualShock AI Calibrator Server" /min cmd /c "cd /d "%ROOT%" && npm run preview"

for /L %%i in (1,1,15) do (
    powershell -NoProfile -Command "try { $r = Invoke-WebRequest -Uri '%APP_URL%' -UseBasicParsing -TimeoutSec 1; exit 0 } catch { Start-Sleep -Milliseconds 500; exit 1 }"
    if !errorlevel!==0 goto :open_browser
)

:open_browser
echo [OK] Opening DualShock AI Calibrator v1.1 in Chrome...
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
    start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" "%APP_URL%"
) else if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
    start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" "%APP_URL%"
) else if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" (
    start "" "%LocalAppData%\Google\Chrome\Application\chrome.exe" "%APP_URL%"
) else (
    start "" "%APP_URL%"
)
exit /b 0

:launch_companion_tray
set "COMP_FLAGS=--shape elliptical --output x360 --tray"
goto :run_companion

:launch_companion_live
set "COMP_FLAGS=--shape elliptical --output x360"
goto :run_companion

:launch_companion_dry
set "COMP_FLAGS=--shape elliptical --dry-run"
goto :run_companion

:run_companion
echo.
if not exist "%PY%" (
    echo [ERROR] Python virtualenv not found at: %PY%
    echo Run once in apps\companion: py -m venv .venv ^&^& .\.venv\Scripts\pip install -r requirements.txt
    pause
    goto :menu
)

set "GAME_CFG="
if exist "%DATA_DIR%\game_profiles.json" (
    set "GAME_CFG=%DATA_DIR%\game_profiles.json"
)

set "PROFILE="
for /f "usebackq delims=" %%F in (`powershell -NoProfile -Command "$paths = @('%DIAG_DIR%', '%DATA_DIR%', '%ROOT%', (Join-Path $env:USERPROFILE 'Downloads')); $f = Get-ChildItem -Path $paths -Filter 'ds4_diagnostic_*.json' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1; if ($f) { $f.FullName }"`) do (
    set "PROFILE=%%F"
)

cd /d "%COMPANION%"
if defined GAME_CFG (
    echo [INFO] Loaded per-game profiles: !GAME_CFG!
    "%PY%" -m ds4_companion --game-profiles "!GAME_CFG!" %COMP_FLAGS%
) else if defined PROFILE (
    echo [INFO] Loaded latest AI profile: !PROFILE!
    "%PY%" -m ds4_companion --profile "!PROFILE!" %COMP_FLAGS%
) else (
    echo [WARN] No ds4_diagnostic_*.json found in diagnostics, data\profiles, or Downloads. Using default profile.
    "%PY%" -m ds4_companion %COMP_FLAGS%
)

if errorlevel 1 (
    echo.
    echo [TIP] If ViGEmBus is not installed yet, use Option [4] Dry-Run or install ViGEmBus 1.22.0.
)
echo.
pause
goto :menu

:stop_server
echo.
powershell -NoProfile -Command "$ports = @(4173, 5173); foreach ($p in $ports) { $c = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue; if ($c) { $c | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue }; Write-Host \"[OK] Stopped server on port $p.\" } }"
echo.
pause
goto :menu
