<#
.SYNOPSIS
    STC MCU 烧录 CLI 辅助脚本
.DESCRIPTION
    调用 tools/burn.py 执行 STC 芯片烧录
#>
param(
    [string]$Port,
    [string]$Hex,
    [string]$Chip,
    [ValidateSet('detect', 'flash', 'info')]
    [string]$Action = 'flash',
    [string]$PythonExe = 'python'
)

$burnPy = Join-Path $PSScriptRoot 'tools' 'burn.py'

if (-not (Test-Path -LiteralPath $burnPy)) {
    Write-Host "ERROR: 未找到 burn.py: $burnPy" -ForegroundColor Red
    exit 3
}

$args = @($burnPy, $Action)
if ($Port) { $args += '--port', $Port }
if ($Hex) { $args += '--hex', $Hex }
if ($Chip) { $args += '--chip', $Chip }

$proc = Start-Process -FilePath $PythonExe -ArgumentList $args -NoNewWindow -PassThru -Wait
exit $proc.ExitCode
