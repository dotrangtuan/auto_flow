@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ==================================================
echo   auto_flow - Cap nhat ban moi nhat tu GitHub
echo ==================================================
echo.

if exist ".git" (
  where git >nul 2>nul
  if not errorlevel 1 (
    echo [1/2] Phat hien Git repo. Dang keo ban moi tu GitHub...
    git pull --ff-only origin main
    if errorlevel 1 (
      echo.
      echo [LOI] Khong the git pull tu dong. Kiem tra lai thay doi cuc bo hoac tai ZIP thu cong.
      pause
      exit /b 1
    )
    echo.
    echo [2/2] Da cap nhat xong! Hay mo chrome://extensions va bam Reload (tai lai) auto_flow.
    pause
    exit /b 0
  )
)

echo [1/3] Dang kiem tra ban phat hanh moi nhat tren GitHub...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "$repo = 'dotrangtuan/auto_flow';" ^
  "$rel = Invoke-RestMethod -Uri ('https://api.github.com/repos/' + $repo + '/releases/latest') -Headers @{ 'User-Agent' = 'auto_flow-updater' };" ^
  "$asset = $rel.assets | Where-Object { $_.name -like '*.zip' } | Select-Object -First 1;" ^
  "$zipUrl = if ($asset) { $asset.browser_download_url } else { $rel.zipball_url };" ^
  "$tmp = Join-Path $env:TEMP ('auto_flow_update_' + [guid]::NewGuid().ToString('N'));" ^
  "$zip = Join-Path $tmp 'release.zip';" ^
  "$ext = Join-Path $tmp 'extracted';" ^
  "New-Item -ItemType Directory -Path $tmp -Force | Out-Null;" ^
  "Write-Host ('[2/3] Dang tai phien ban ' + $rel.tag_name + '...');" ^
  "Invoke-WebRequest -Uri $zipUrl -OutFile $zip -Headers @{ 'User-Agent' = 'auto_flow-updater' };" ^
  "Expand-Archive -Path $zip -DestinationPath $ext -Force;" ^
  "$manifest = Get-ChildItem -Path $ext -Filter 'manifest.json' -Recurse | Select-Object -First 1;" ^
  "if (-not $manifest) { throw 'Khong tim thay manifest.json trong goi cap nhat.' };" ^
  "$src = $manifest.Directory.FullName;" ^
  "Write-Host '[3/3] Dang chep de cac file cap nhat...';" ^
  "Copy-Item -Path (Join-Path $src '*') -Destination (Get-Location).Path -Recurse -Force;" ^
  "Remove-Item -Path $tmp -Recurse -Force -ErrorAction SilentlyContinue;" ^
  "Write-Host ''; Write-Host ('Da cap nhat thanh cong len ' + $rel.tag_name + '!') -ForegroundColor Green;"

if errorlevel 1 (
  echo.
  echo [LOI] Cap nhat that bai. Ban co the tai thu cong tai: https://github.com/dotrangtuan/auto_flow/releases
  pause
  exit /b 1
)

echo.
echo Buoc cuoi: Mo chrome://extensions va bam nut Reload (tai lai) tren auto_flow, sau do F5 trang Flow.
pause
