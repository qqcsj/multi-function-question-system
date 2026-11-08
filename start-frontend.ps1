param([int]$Port = 8765, [int]$BackendPort = 8080, [string]$BindAddress = '0.0.0.0')
$ErrorActionPreference = 'Stop'
python (Join-Path $PSScriptRoot 'frontend-a/server.py') --port $Port --backend "http://127.0.0.1:$BackendPort" --host $BindAddress
if ($LASTEXITCODE -ne 0) { throw 'Frontend startup failed. See the Python output above.' }
