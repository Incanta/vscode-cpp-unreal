#!/usr/bin/env pwsh
<#
.SYNOPSIS
  Run the benchmark harness with sensible defaults.

.PARAMETER Project
  Path to the .uproject file. Required.

.PARAMETER EngineRoot
  Path to UE engine root. Auto-detected if omitted.

.PARAMETER Scenarios
  Comma-separated list of scenarios. Default: all.

.PARAMETER Output
  Output JSON file. Default: bench/results/run-<timestamp>.json.

.PARAMETER Iterations
  Iterations per scenario (default 3).
#>
param(
    [Parameter(Mandatory=$true)]
    [string]$Project,
    [string]$EngineRoot = "",
    [string]$Scenarios = "cold-open,warm-open,goto-def,find-refs,completion,memory",
    [string]$Output = "",
    [int]$Iterations = 3
)

$ErrorActionPreference = "Stop"
$Root = Split-Path $PSScriptRoot -Parent

if (-not $Output) {
    $ts = Get-Date -Format "yyyyMMdd-HHmmss"
    $Output = Join-Path $Root "bench\results\run-$ts.json"
}

$args = @(
    "bench/run.js",
    "--project", $Project,
    "--output", $Output,
    "--iterations", $Iterations
)

foreach ($s in $Scenarios.Split(',')) {
    $args += "--scenario"
    $args += $s.Trim()
}

if ($EngineRoot) {
    $env:UE_ENGINE_ROOT = $EngineRoot
}

Write-Host "Running benchmark..."
node @args

if ($LASTEXITCODE -eq 0) {
    Write-Host "`nResults: $Output"
    
    $Baseline = Join-Path $Root "bench\results\baseline.json"
    if (Test-Path $Baseline) {
        Write-Host "`nComparing against baseline..."
        node "bench/compare.js" --baseline $Baseline --actual $Output --threshold 0.15
    }
}
