param(
  [string]$SourceRoot = ".",
  [string]$InstallRoot = "$env:LOCALAPPDATA\AutoresearchLab",
  [switch]$Force,
  [switch]$AddToUserPath
)

$ErrorActionPreference = "Stop"

function Resolve-ExistingPath {
  param([string]$PathValue)
  if (-not (Test-Path -LiteralPath $PathValue)) {
    throw "Path does not exist: $PathValue"
  }
  return (Resolve-Path -LiteralPath $PathValue).Path
}

$resolvedSource = Resolve-ExistingPath $SourceRoot
$resolvedInstallParent = Split-Path -Parent $InstallRoot
if (-not (Test-Path -LiteralPath $resolvedInstallParent)) {
  New-Item -ItemType Directory -Path $resolvedInstallParent -Force | Out-Null
}
$resolvedInstallParent = (Resolve-Path -LiteralPath $resolvedInstallParent).Path
$installLeaf = Split-Path -Leaf $InstallRoot
$resolvedInstall = Join-Path $resolvedInstallParent $installLeaf

if ((Test-Path -LiteralPath $resolvedInstall) -and (-not $Force)) {
  throw "Install root already exists. Re-run with -Force to replace it: $resolvedInstall"
}

if (Test-Path -LiteralPath $resolvedInstall) {
  if (-not ((Split-Path -Leaf $resolvedInstall) -like "AutoresearchLab*")) {
    throw "Refusing to remove unexpected install root: $resolvedInstall"
  }
  Remove-Item -LiteralPath $resolvedInstall -Recurse -Force
}

New-Item -ItemType Directory -Path $resolvedInstall -Force | Out-Null
Get-ChildItem -LiteralPath $resolvedSource -Force | ForEach-Object {
  Copy-Item -LiteralPath $_.FullName -Destination $resolvedInstall -Recurse -Force
}

$binRoot = Join-Path $resolvedInstall "bin"
if (-not (Test-Path -LiteralPath $binRoot)) {
  New-Item -ItemType Directory -Path $binRoot -Force | Out-Null
}

if ($AddToUserPath) {
  $currentUserPath = [Environment]::GetEnvironmentVariable("Path", "User")
  $pathParts = @()
  if ($currentUserPath) {
    $pathParts = $currentUserPath -split ";"
  }
  if ($pathParts -notcontains $binRoot) {
    $newUserPath = (@($binRoot) + $pathParts) -join ";"
    [Environment]::SetEnvironmentVariable("Path", $newUserPath, "User")
  }
}

Write-Output "installed=$resolvedInstall"
Write-Output "bin=$binRoot"
Write-Output "try=$binRoot\arl.cmd doctor"
