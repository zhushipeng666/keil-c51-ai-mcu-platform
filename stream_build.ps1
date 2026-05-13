param(
    [string]$Project,
    [string]$Target,
    [switch]$Flash,
    [switch]$Clean
)

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$config = Import-PowerShellDataFile "$ScriptDir\config.psd1"
$UV4 = $config.UV4Path

if (-not (Test-Path $UV4)) {
    Write-Output "ERROR:UV4.exe not found: $UV4"
    exit 1
}
if (-not $Project) { $Project = Join-Path $config.ProjectPath $config.ProjectFile }
if (-not (Test-Path $Project)) {
    Write-Output "ERROR:Project not found: $Project"
    exit 1
}

$ProjectDir = Split-Path -Parent $Project
$ProjectName = Split-Path -Leaf $Project

$args = @("-j0")
if ($Target) { $args += "-t"; $args += $Target }
if ($Clean)  { $args += "-c" }
if ($Flash)  { $args += "-f" } else { $args += "-b" }
$args += $ProjectName

$logFile = Join-Path $ProjectDir "build_stream.log"
$args += "-o"; $args += $logFile

Write-Output "========================================"
Write-Output "Keil C51 Build - $ProjectName"
Write-Output "UV4: $UV4"
Write-Output "========================================"

Push-Location $ProjectDir
try {
    & $UV4 $args 2>&1 | ForEach-Object { Write-Output $_ }
    $exitCode = $LASTEXITCODE
} finally {
    Pop-Location
}

Write-Output ""
Write-Output "EXIT_CODE:$exitCode"

$errorMap = @{
    [int]0  = "OK (0)"
    [int]1  = "WARNINGS (1)"
    [int]2  = "ERRORS (2)"
    [int]3  = "FATAL (3)"
    [int]11 = "Cannot open project (11)"
    [int]12 = "Device not found (12)"
    [int]13 = "Write project error (13)"
    [int]15 = "XML read error (15)"
    [int]20 = "Cannot convert project (20)"
    [int]41 = "Cannot create log (41)"
}
$desc = $errorMap[$exitCode]
if (-not $desc) { $desc = "UNKNOWN ($exitCode)" }
Write-Output "RESULT:$desc"

if (Test-Path $logFile) {
    Write-Output ""
    Write-Output "--- Build Log ---"
    Get-Content $logFile | ForEach-Object { Write-Output $_ }
}

exit $exitCode