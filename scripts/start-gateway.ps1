# Loads profiles/local.env into the environment and starts the LiteLLM gateway.
Get-Content "$PSScriptRoot\..\profiles\local.env" | ForEach-Object {
  if ($_ -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') { Set-Item "env:$($Matches[1])" $Matches[2] }
}
$env:PYTHONUTF8 = '1'
litellm --config "$PSScriptRoot\..\gateway\config.yaml" --port 4000
