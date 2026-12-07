# Script de inicio local para Comercio Fácil México (mxfacil)
$ErrorActionPreference = "Stop"

$root = $PSScriptRoot
$mysqlExe = "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqld.exe"
$mysqlData = "$root\.audit\mysql"
$previewHost = "127.0.0.1"
$previewPort = 5174
$previewUrl = "http://${previewHost}:$previewPort"
$testLoopback = "::1"
$apiUrl = "http://[${testLoopback}]:3001"

function Test-PreviewMySql {
    $tcp = [System.Net.Sockets.TcpClient]::new([System.Net.Sockets.AddressFamily]::InterNetworkV6)
    try {
        $tcp.Connect($testLoopback, 3318)
        return $true
    } catch {
        return $false
    } finally {
        $tcp.Dispose()
    }
}

Write-Host "==========================================================" -ForegroundColor Green
Write-Host " Iniciando Comercio Facil Mexico (Entorno Local Completo) " -ForegroundColor Green
Write-Host "==========================================================" -ForegroundColor Green

# 1. Iniciar MySQL (puerto 3318)
if (-not (Test-PreviewMySql)) {
    Write-Host "[1/3] Iniciando MySQL de pruebas en [${testLoopback}]:3318..." -ForegroundColor Cyan
    Start-Process -FilePath $mysqlExe -ArgumentList "--datadir=`"$mysqlData`" --bind-address=$testLoopback --port=3318 --console" -WindowStyle Hidden

    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        Start-Sleep -Seconds 1
        if (Test-PreviewMySql) {
            break
        }
    }
    if (-not (Test-PreviewMySql)) {
        throw "MySQL de pruebas no respondio en [${testLoopback}]:3318."
    }
}
Write-Host "[1/3] MySQL de pruebas listo en [${testLoopback}]:3318." -ForegroundColor Green

# 2. Iniciar o reutilizar la API de pruebas (puerto 3001)
$backendProc = $null
$listener = Get-NetTCPConnection -State Listen -LocalAddress $testLoopback -LocalPort 3001 -ErrorAction SilentlyContinue |
    Select-Object -First 1
if ($listener) {
    $owner = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)"
    if ($owner.Name -ne "node.exe" -or $owner.CommandLine -notmatch '[\\/]serve-local\.js"?\s+--local-preview(?:\s|$)') {
        throw "La direccion $apiUrl ya esta ocupada por otro servicio."
    }
    Write-Host "[2/3] API de pruebas activa en $apiUrl." -ForegroundColor Cyan
} else {
    Write-Host "[2/3] Iniciando API de pruebas en $apiUrl..." -ForegroundColor Cyan
    $backendProc = Start-Process -FilePath "node" -ArgumentList "test/serve-local.js", "--local-preview" -WorkingDirectory "$root\backend" -PassThru -WindowStyle Hidden
}

$apiReady = $false
for ($attempt = 0; $attempt -lt 20 -and -not $apiReady; $attempt++) {
    if ($backendProc -and $backendProc.HasExited) {
        throw "La API de pruebas termino con codigo $($backendProc.ExitCode)."
    }
    try {
        $apiReady = (Invoke-RestMethod -Uri "$apiUrl/api/health" -TimeoutSec 1).status -eq "ok"
    } catch {
        Start-Sleep -Milliseconds 500
    }
}
if (-not $apiReady) {
    throw "La API de pruebas no respondio en $apiUrl."
}

# 3. Iniciar Frontend Vite (puerto 5174)
Write-Host "[3/3] Iniciando Frontend React + Vite en $previewUrl..." -ForegroundColor Cyan
Write-Host ""
Write-Host "----------------------------------------------------------" -ForegroundColor Yellow
Write-Host " Accesos rápidos:" -ForegroundColor Yellow
Write-Host " - Tienda / Catálogo:    $previewUrl/catalogo" -ForegroundColor White
Write-Host " - Inicio de Sesión:     $previewUrl/auth" -ForegroundColor White
Write-Host " - Panel Administrador:  $previewUrl/admin/dashboard" -ForegroundColor White
Write-Host " - Panel Vendedor:       $previewUrl/vendedor/dashboard" -ForegroundColor White
Write-Host ""
Write-Host " Cuentas de prueba preconfiguradas (contraseña: CompraPrueba!2026):" -ForegroundColor Yellow
Write-Host " - Cliente:  cliente@example.test" -ForegroundColor White
Write-Host " - Admin:    admin@example.test" -ForegroundColor White
Write-Host " - Vendedor: vendedor@example.test" -ForegroundColor White
Write-Host "----------------------------------------------------------" -ForegroundColor Yellow
Write-Host ""

$previousApiUrl = $env:VITE_API_URL
try {
    # Este valor tiene prioridad sobre los archivos .env de Vite.
    $env:VITE_API_URL = "/api"
    npm.cmd --prefix "$root\frontend" run dev -- --mode local-preview --host $previewHost --port $previewPort --strictPort
    if ($LASTEXITCODE -ne 0) {
        throw "No se pudo iniciar Vite en $previewUrl (codigo $LASTEXITCODE)."
    }
} finally {
    $env:VITE_API_URL = $previousApiUrl
}
