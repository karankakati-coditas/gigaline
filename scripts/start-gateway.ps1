# Starts the LiteLLM gateway (official Docker image, which ships a working Prisma setup) on a port.
# Reads profiles/local.env. If DATABASE_URL is set there, per-model usage is stored in Postgres;
# "localhost" in that URL is rewritten to host.docker.internal for the container.
# Usage: powershell -File scripts/start-gateway.ps1 [-Port 4000] [-Name litellm-gateway]
param(
  [int]$Port = 4000,
  [string]$Name = 'litellm-gateway',
  [string]$Image = 'ghcr.io/berriai/litellm:main-stable'
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root 'profiles\local.env'
$config = (Resolve-Path (Join-Path $root 'gateway\config.yaml')).Path

$want = 'MODEL_BASE', 'MODEL_ID', 'MODEL_KEY', 'LITELLM_MASTER_KEY', 'DATABASE_URL'
$lines = foreach ($line in Get-Content $envFile) {
  if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$' -and $want -contains $Matches[1]) {
    $v = $Matches[2]
    if ($Matches[1] -eq 'DATABASE_URL') { $v = $v -replace '@(localhost|127\.0\.0\.1)', '@host.docker.internal' }
    "$($Matches[1])=$v"
  }
}
$tmp = Join-Path $env:TEMP "gigaline-gateway-$PID.env"
Set-Content -Path $tmp -Value $lines -Encoding ascii
try {
  docker rm -f $Name 2>$null | Out-Null
  docker run -d --name $Name --restart unless-stopped -p "${Port}:4000" --env-file $tmp -v "${config}:/app/config.yaml:ro" $Image --config /app/config.yaml --port 4000
} finally {
  Remove-Item $tmp -ErrorAction SilentlyContinue
}
