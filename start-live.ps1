# Starts the bakery app (port 3000) and ngrok tunnel as detached processes,
# syncs PUBLIC_BASE_URL in .env with the live tunnel URL, and regenerates the QR.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ngrok = 'C:\Users\HANMANTH\AppData\Local\Programs\Python\Python312\Scripts\ngrok.exe'
$node = (Get-Command node).Source

function Test-Port($port) {
    try {
        $c = New-Object Net.Sockets.TcpClient('127.0.0.1', $port)
        $c.Close()
        return $true
    } catch { return $false }
}

if (-not (Test-Port 3000)) {
    Start-Process -FilePath $node -ArgumentList 'src/server.js' -WorkingDirectory $root -WindowStyle Hidden
    Write-Output 'Started bakery server on port 3000'
} else {
    Write-Output 'Bakery server already running on port 3000'
}

if (-not (Test-Port 4040)) {
    Start-Process -FilePath $ngrok -ArgumentList 'http 3000' -WorkingDirectory $root -WindowStyle Hidden
    Write-Output 'Started ngrok tunnel'
} else {
    Write-Output 'ngrok already running'
}

$tunnel = $null
for ($i = 0; $i -lt 20; $i++) {
    try {
        $api = Invoke-RestMethod -Uri 'http://127.0.0.1:4040/api/tunnels' -TimeoutSec 2
        $tunnel = ($api.tunnels | Where-Object { $_.proto -eq 'https' } | Select-Object -First 1).public_url
        if ($tunnel) { break }
    } catch {}
    Start-Sleep -Seconds 1
}
if (-not $tunnel) { throw 'Could not read ngrok tunnel URL from http://127.0.0.1:4040' }

$envPath = Join-Path $root '.env'
if (Test-Path $envPath) {
    $lines = Get-Content $envPath
    $found = $false
    $lines = $lines | ForEach-Object {
        if ($_ -match '^PUBLIC_BASE_URL=') {
            $found = $true
            "PUBLIC_BASE_URL=$tunnel"
        } else { $_ }
    }
    if (-not $found) { $lines += "PUBLIC_BASE_URL=$tunnel" }
    Set-Content -Path $envPath -Value $lines -Encoding UTF8
}

Push-Location $root
try { & node src/make-qr.js $tunnel } finally { Pop-Location }
Write-Output "Live URL: $tunnel"
