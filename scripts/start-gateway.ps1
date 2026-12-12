# Loads profiles/local.env into the environment and starts the LiteLLM gateway.
# If DATABASE_URL is set in local.env the gateway uses it for per-model usage tracking.
param([int]$Port = 4000)
Get-Content "$PSScriptRoot\..\profiles\local.env" | ForEach-Object {
  if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') { Set-Item "env:$($Matches[1])" $Matches[2] }
}
$env:PYTHONUTF8 = '1'
litellm --config "$PSScriptRoot\..\gateway\config.yaml" --port $Port
