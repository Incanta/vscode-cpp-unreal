#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Package the vscode-cpp-unreal extension into a .vsix file.

.DESCRIPTION
  Builds the TypeScript extension and calls vsce to produce the .vsix.
  The VSIX does not bundle clangd — users install it separately.

.PARAMETER Version
  Override the version in package.json. Optional.
#>
param(
    [string]$Version = ""
)

$ErrorActionPreference = "Stop"
$Root = Split-Path $PSScriptRoot -Parent
$ExtDir = Join-Path $Root "extension"

Write-Host "=== vscode-cpp-unreal packager ===" -ForegroundColor Cyan

Push-Location $ExtDir
try {
    Write-Host "`nInstalling dependencies..."
    npm ci --silent
    if ($LASTEXITCODE -ne 0) { Write-Error "npm ci failed"; exit 1 }

    Write-Host "`nBuilding TypeScript..."
    npm run build
    if ($LASTEXITCODE -ne 0) { Write-Error "Build failed"; exit 1 }

    if ($Version) {
        Write-Host "`nSetting version to $Version..."
        npm version $Version --no-git-tag-version
        if ($LASTEXITCODE -ne 0) { Write-Error "npm version failed"; exit 1 }
    }

    Write-Host "`nPackaging .vsix..."
    npx vsce package --no-dependencies
    if ($LASTEXITCODE -ne 0) { Write-Error "vsce package failed"; exit 1 }

    $vsixFile = Get-ChildItem "*.vsix" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($vsixFile) {
        $size = [math]::Round($vsixFile.Length / 1MB, 2)
        Write-Host "`n=== Package complete ===" -ForegroundColor Green
        Write-Host "Output: $($vsixFile.FullName) ($size MB)"
    }
} finally {
    Pop-Location
}
