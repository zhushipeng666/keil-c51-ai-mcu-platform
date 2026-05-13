param(
    [switch]$BuildOutputs,
    [switch]$Snapshots,
    [switch]$Apply
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)

if (-not $BuildOutputs -and -not $Snapshots) {
    $BuildOutputs = $true
}

$candidates = New-Object System.Collections.Generic.List[string]

function Add-CandidatesFromPattern {
    param([string]$Pattern)
    Get-ChildItem -LiteralPath $Root -Recurse -Force -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -like $Pattern } |
        ForEach-Object { $candidates.Add($_.FullName) }
}

if ($BuildOutputs) {
    $demoDir = Join-Path $Root "demo"
    $outDir = Join-Path $demoDir "out"

    if (Test-Path -LiteralPath $outDir) {
        Get-ChildItem -LiteralPath $outDir -Force -ErrorAction SilentlyContinue |
            ForEach-Object { $candidates.Add($_.FullName) }
    }

    Get-ChildItem -LiteralPath $demoDir -Filter "*.log" -File -Force -ErrorAction SilentlyContinue |
        ForEach-Object { $candidates.Add($_.FullName) }
}

if ($Snapshots) {
    $snapshotDir = Join-Path $Root "snapshots"
    if (Test-Path -LiteralPath $snapshotDir) {
        Get-ChildItem -LiteralPath $snapshotDir -Force -ErrorAction SilentlyContinue |
            ForEach-Object { $candidates.Add($_.FullName) }
    }
}

$mode = if ($Apply) { "APPLY" } else { "DRY_RUN" }
Write-Output "MODE:$mode"

$uniqueCandidates = $candidates | Sort-Object -Unique
foreach ($path in $uniqueCandidates) {
    Write-Output "CANDIDATE:$path"
    if ($Apply) {
        Remove-Item -LiteralPath $path -Recurse -Force -ErrorAction Stop
        Write-Output "REMOVED:$path"
    }
}

Write-Output "COUNT:$($uniqueCandidates.Count)"
