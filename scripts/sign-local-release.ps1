param(
  [string]$ReleaseRoot = ".",
  [string]$CertThumbprint,
  [string]$TimestampServer,
  [switch]$IncludeBinaries,
  [switch]$VerifyOnly
)

$ErrorActionPreference = "Stop"

function Resolve-ReleaseRoot {
  param([string]$PathValue)
  if (-not (Test-Path -LiteralPath $PathValue)) {
    throw "Release root does not exist: $PathValue"
  }
  return (Resolve-Path -LiteralPath $PathValue).Path
}

function Get-RelativePath {
  param(
    [string]$Root,
    [string]$PathValue
  )
  $rootUri = New-Object System.Uri(($Root.TrimEnd('\') + '\'))
  $pathUri = New-Object System.Uri($PathValue)
  return [System.Uri]::UnescapeDataString($rootUri.MakeRelativeUri($pathUri).ToString()).Replace('/', '\')
}

function Find-CodeSigningCertificate {
  param([string]$Thumbprint)
  if (-not $Thumbprint) {
    throw "CertThumbprint is required for signing. Use -VerifyOnly to inspect an existing package."
  }
  $normalized = $Thumbprint -replace '\s', ''
  $cert = Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert |
    Where-Object { ($_.Thumbprint -replace '\s', '') -ieq $normalized } |
    Select-Object -First 1
  if (-not $cert) {
    throw "No CurrentUser code-signing certificate found for thumbprint $Thumbprint"
  }
  if (-not $cert.HasPrivateKey) {
    throw "Certificate $Thumbprint does not have a private key"
  }
  return $cert
}

$resolvedRoot = Resolve-ReleaseRoot $ReleaseRoot
$targetRelatives = @(
  "VERIFY_RELEASE.ps1",
  "scripts\install-local.ps1"
)
if ($IncludeBinaries) {
  $targetRelatives += @(
    "runtime\arl-codex\bin\arl-codex-exec.exe",
    "runtime\arl-codex\bin\arl-codexd.exe",
    "native\pathguard\bin\arl-pathguard.exe"
  )
}

$targets = @()
foreach ($relative in $targetRelatives) {
  $path = Join-Path $resolvedRoot $relative
  if (Test-Path -LiteralPath $path) {
    $targets += (Resolve-Path -LiteralPath $path).Path
  }
}

if (-not $VerifyOnly) {
  $cert = Find-CodeSigningCertificate $CertThumbprint
  foreach ($target in $targets) {
    $signArgs = @{
      FilePath = $target
      Certificate = $cert
      HashAlgorithm = "SHA256"
    }
    if ($TimestampServer) {
      $signArgs.TimestampServer = $TimestampServer
    }
    $signature = Set-AuthenticodeSignature @signArgs
    if ($signature.Status -ne "Valid") {
      throw "Failed to sign $(Get-RelativePath $resolvedRoot $target): $($signature.Status) $($signature.StatusMessage)"
    }
  }
}

$entries = @()
foreach ($relative in $targetRelatives) {
  $path = Join-Path $resolvedRoot $relative
  if (-not (Test-Path -LiteralPath $path)) {
    $entries += [pscustomobject]@{
      path = $relative.Replace('\', '/')
      present = $false
      status = "missing"
      signer_subject = $null
      signer_thumbprint = $null
    }
    continue
  }
  $signature = Get-AuthenticodeSignature -LiteralPath $path
  $entries += [pscustomobject]@{
    path = $relative.Replace('\', '/')
    present = $true
    status = $signature.Status.ToString()
    signer_subject = if ($signature.SignerCertificate) { $signature.SignerCertificate.Subject } else { $null }
    signer_thumbprint = if ($signature.SignerCertificate) { $signature.SignerCertificate.Thumbprint } else { $null }
  }
}

$presentEntries = @($entries | Where-Object { $_.present })
$validEntries = @($presentEntries | Where-Object { $_.status -eq "Valid" })
$overall = "unsigned"
if ($presentEntries.Count -gt 0 -and $validEntries.Count -eq $presentEntries.Count) {
  $overall = "signed"
} elseif (@($presentEntries | Where-Object { $_.status -notin @("NotSigned", "UnknownError") }).Count -gt 0) {
  $overall = "invalid"
}

$status = [pscustomobject]@{
  status = $overall
  signed = ($overall -eq "signed")
  generated_at = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
  timestamp_server = if ($TimestampServer) { $TimestampServer } else { $null }
  targets = $entries
}

$statusPath = Join-Path $resolvedRoot "SIGNING_STATUS.json"
$status | ConvertTo-Json -Depth 6 | Set-Content -LiteralPath $statusPath -Encoding UTF8

Write-Output "signing_status=$overall"
Write-Output "targets=$($entries.Count)"
