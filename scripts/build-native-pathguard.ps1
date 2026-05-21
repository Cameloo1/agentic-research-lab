$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$vsDevCmd = "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\Tools\VsDevCmd.bat"
$cmake = "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools\Common7\IDE\CommonExtensions\Microsoft\CMake\CMake\bin\cmake.exe"

if (-not (Test-Path -LiteralPath $vsDevCmd)) {
  throw "Visual Studio BuildTools VsDevCmd.bat not found: $vsDevCmd"
}
if (-not (Test-Path -LiteralPath $cmake)) {
  throw "Visual Studio CMake not found: $cmake"
}

$source = Join-Path $repoRoot "native\pathguard"
$build = Join-Path $source "build"
$cmd = "`"$vsDevCmd`" -arch=x64 && `"$cmake`" -S `"$source`" -B `"$build`" -G `"Visual Studio 17 2022`" -A x64 && `"$cmake`" --build `"$build`" --config Release"
cmd.exe /d /s /c $cmd

$binary = Join-Path $build "Release\arl-pathguard.exe"
if (-not (Test-Path -LiteralPath $binary)) {
  throw "Native pathguard binary was not produced: $binary"
}
Write-Output "native_pathguard=$binary"
