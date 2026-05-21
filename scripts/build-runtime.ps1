param(
  [switch]$Release
)

$ErrorActionPreference = "Stop"
$env:Path = "$env:USERPROFILE\.cargo\bin;$env:Path"
$env:RUSTUP_TOOLCHAIN = "stable-x86_64-pc-windows-msvc"

$profileArgs = @()
if ($Release) {
  $profileArgs += "--release"
}

Push-Location "$PSScriptRoot\..\runtime\arl-codex\shim"
try {
  cargo test
  cargo build --bins @profileArgs
}
finally {
  Pop-Location
}

