param(
  [string]$Objective = ".\examples\objectives\code-bugfix-openrouter-smoke.yaml",
  [string]$Model = "openai/gpt-5.4-mini",
  [string]$Reasoning = "",
  [switch]$SkipPreflight
)

$ErrorActionPreference = "Stop"

$scriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$releaseRoot = (Resolve-Path -LiteralPath (Join-Path $scriptRoot "..")).Path
$cliPath = Join-Path $releaseRoot "packages\cli\src\arl.mjs"

$requiredApproval = "I approve running the live OpenRouter smoke test using .env.local OPENROUTER_API_KEY and sending examples/objectives/code-bugfix-openrouter-smoke.yaml objective data to OpenRouter model openai/gpt-5.4-mini."

Write-Host "This smoke test sends objective data to OpenRouter using OPENROUTER_API_KEY from the environment or .env.local."
Write-Host "Release root: $releaseRoot"
Write-Host "Objective: $Objective"
Write-Host "Model: $Model"
Write-Host ""
Write-Host "Type the exact approval sentence below to continue:"
Write-Host $requiredApproval
Write-Host ""

$approval = Read-Host "Approval"
if ($approval -ne $requiredApproval) {
  throw "Approval text did not match exactly. Refusing to run the live OpenRouter smoke test."
}

$nodeArgs = @(
  $cliPath,
  "run",
  "--runtime",
  "openrouter",
  $Objective,
  "--model",
  $Model
)

if ($Reasoning.Trim().Length -gt 0) {
  $nodeArgs += @("--reasoning", $Reasoning)
}

Push-Location -LiteralPath $releaseRoot
try {
  & node @nodeArgs

  if (-not $SkipPreflight) {
    & node $cliPath "preflight"
  }
} finally {
  Pop-Location
}
