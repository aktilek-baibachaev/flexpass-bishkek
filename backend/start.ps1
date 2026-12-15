# FlexPass: запустить PostgreSQL, бэкенд (FastAPI) и Cloudflare Tunnel на этом компьютере.
# Запуск: двойной щелчок по backend\start.cmd. Остановить: backend\stop.cmd.
# Сайт и API: http://127.0.0.1:8000/flexpass-bishkek/ — и адрес туннеля https://….trycloudflare.com (он новый при каждом запуске).
param([int]$Port = 8000, [switch]$NoTunnel)
$ErrorActionPreference = "Continue"   # коды выхода программ проверяем сами (throw)
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$env:PYTHONIOENCODING = "utf-8"
$Repo = Split-Path $PSScriptRoot -Parent
$EnvFile = Join-Path $Repo "backend\.env"
if (-not (Test-Path $EnvFile)) { throw "Нет backend\.env — сначала backend\setup.cmd" }
$cfg = @{}
foreach ($line in Get-Content -Encoding UTF8 $EnvFile) { if ($line -match '^\s*([A-Z_]+)=(.*)$') { $cfg[$Matches[1]] = $Matches[2].Trim() } }

# PostgreSQL на Windows не работает, если в пути к его папкам есть русские буквы (initdb падает:
# invalid byte sequence for encoding "UTF8"). Берём короткое имя папки 8.3 — в нём только латиница.
function Get-AsciiPath([string]$path) {
    if ($path -match '^[\x00-\x7F]*$') { return $path }
    $short = (cmd /c "for %I in (""$path"") do @echo %~sI" | Select-Object -Last 1).Trim()
    if ($short -match '^[\x00-\x7F]*$') { return $short }
    throw "В пути $path есть русские буквы, а коротких имён 8.3 нет. Укажите папку латиницей: -Runtime C:\fp-runtime"
}
$Runtime = $cfg["FLEXPASS_RUNTIME"]
$PgPort = $cfg["FLEXPASS_PG_PORT"]
$RtA = Get-AsciiPath $Runtime
$PgBin = Join-Path $RtA "pgsql\bin"
$PgData = Join-Path $RtA "pgdata"
$Py = Join-Path $Repo ".venv\Scripts\python.exe"
$Pids = Join-Path $Runtime "pids.txt"

# Программы запускаем отдельно от этого окна (через WMI): закрыли окно — сервер работает дальше,
# и окно не ждёт, пока они закончатся. Окна программ скрыты, вывод — в файлы журнала.
function Start-Detached([string]$commandLine, [string]$workDir) {
    $startup = New-CimInstance -ClassName Win32_ProcessStartup -Namespace root/cimv2 -ClientOnly -Property @{ ShowWindow = [UInt16]0 }
    $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
        CommandLine = $commandLine; CurrentDirectory = $workDir; ProcessStartupInformation = $startup }
    if ($r.ReturnValue -ne 0) { throw "Не удалось запустить ($($r.ReturnValue)): $commandLine" }
    return $r.ProcessId
}

function Start-Postgres {
    $pgctl = Join-Path $PgBin "pg_ctl.exe"
    $log = Join-Path $RtA "postgres.log"
    $null = Start-Detached "`"$pgctl`" -D `"$PgData`" -l `"$log`" -o `"-p $PgPort -c listen_addresses=localhost`" start" $RtA
    foreach ($i in 1..30) {
        Start-Sleep -Seconds 1
        & $pgctl -D $PgData status | Out-Null
        if (-not $LASTEXITCODE) { Write-Host "PostgreSQL запущен (порт $PgPort)"; return 0 }
    }
    return 1
}

# Уже запущен? Тогда только напоминаем адреса (перезапуск: сначала backend\stop.cmd)
try {
    $h = Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 2
    if ($h.ok) {
        Write-Host "FlexPass уже работает: http://127.0.0.1:$Port/flexpass-bishkek/" -ForegroundColor Yellow
        $saved = Join-Path $Runtime "tunnel_url.txt"
        if (Test-Path $saved) { Write-Host "Туннель: $(Get-Content $saved)" }
        Write-Host "Перезапустить: backend\stop.cmd, потом backend\start.cmd"
        exit 0
    }
} catch { }

# 1. PostgreSQL
& (Join-Path $PgBin "pg_ctl.exe") -D $PgData status | Out-Null
if ($LASTEXITCODE) {
    if (Start-Postgres) { throw "PostgreSQL не запустился: смотрите $RtA\postgres.log" }
}

# 2. Бэкенд (uvicorn), только на этом компьютере: 127.0.0.1
$apiLog = Join-Path $Runtime "api.log"
$apiPid = Start-Detached "cmd.exe /s /c `"`"$Py`" backend\manage.py serve --port $Port > `"$apiLog`" 2>&1`"" $Repo
Set-Content $Pids "api=$apiPid"
$ok = $false
foreach ($i in 1..40) {
    Start-Sleep -Seconds 1
    try { $h = Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 2; $ok = $h.ok; break } catch { }
}
if (-not $ok) { throw "Бэкенд не ответил: смотрите $apiLog" }
Write-Host "Бэкенд: http://127.0.0.1:$Port/flexpass-bishkek/  (API: /api/health, документация: /docs)" -ForegroundColor Green

# 3. Cloudflare Tunnel (quick tunnel: без аккаунта, адрес новый при каждом запуске)
if (-not $NoTunnel) {
    $log = Join-Path $Runtime "tunnel.log"
    if (Test-Path $log) { Remove-Item $log }
    $cf = Join-Path $Runtime "cloudflared.exe"
    $cfPid = Start-Detached "cmd.exe /s /c `"`"$cf`" tunnel --no-autoupdate --url http://127.0.0.1:$Port > `"$log`" 2>&1`"" $Runtime
    Add-Content $Pids "tunnel=$cfPid"
    $url = $null
    foreach ($i in 1..60) {
        Start-Sleep -Seconds 1
        if (Test-Path $log) {
            $m = Select-String -Path $log -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -First 1
            if ($m) { $url = $m.Matches[0].Value; break }
        }
    }
    if ($url) {
        Set-Content (Join-Path $Runtime "tunnel_url.txt") "$url/flexpass-bishkek/"
        Write-Host "Туннель: $url/flexpass-bishkek/" -ForegroundColor Green
        Write-Host "Сайт на GitHub Pages с этим сервером: https://aktilek-baibachaev.github.io/flexpass-bishkek/?api=$url"
    } else {
        Write-Warning "Адрес туннеля не появился за 60 секунд: смотрите $log"
    }
}
