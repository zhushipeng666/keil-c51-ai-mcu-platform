<#
.SYNOPSIS
    Keil C51 命令行编译/烧录工具
.DESCRIPTION
    封装 UV4.exe 的命令行调用，支持编译、烧录、许可证检测重试、错误码解析。
.PARAMETER Project
    .uvproj 项目文件路径（可选，默认使用 config.psd1 中的配置）
.PARAMETER Target
    指定编译目标名称
.PARAMETER Flash
    编译后自动烧录（-f 参数）
.PARAMETER ListTargets
    列出项目中的所有目标
.PARAMETER Clean
    编译前清理
.EXAMPLE
    .\build.ps1
    .\build.ps1 -Project "E:\my51\led.uvproj" -Flash
    .\build.ps1 -Target "Debug" -Clean
#>

param(
    [string]$Project,
    [string]$Target,
    [switch]$Flash,
    [switch]$ListTargets,
    [switch]$Clean
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

# 加载配置
$config = Import-PowerShellDataFile "$ScriptDir\config.psd1"
$UV4 = $config.UV4Path
$LicenseRetryMax = $config.LicenseRetryMax
$LicenseRetryWait = $config.LicenseRetryWait

if (-not (Test-Path $UV4)) {
    Write-Host "[ERROR] UV4.exe 不存在: $UV4" -ForegroundColor Red
    Write-Host "请编辑 config.psd1 中的 UV4Path" -ForegroundColor Yellow
    exit 1
}

# 确定项目路径
if (-not $Project) {
    $Project = Join-Path $config.ProjectPath $config.ProjectFile
}
if (-not (Test-Path $Project)) {
    Write-Host "[ERROR] 项目文件不存在: $Project" -ForegroundColor Red
    exit 1
}

$ProjectDir = Split-Path -Parent $Project
$ProjectName = Split-Path -Leaf $Project

# 错误码含义表
$ErrorCodes = @{
    0  = "编译成功"
    1  = "有警告"
    2  = "有错误"
    3  = "致命错误"
    11 = "无法打开项目文件写入"
    12 = "设备名称在数据库中未找到"
    13 = "写入项目文件出错"
    15 = "读取导入 XML 文件出错"
    20 = "无法转换项目文件"
    41 = "无法创建日志文件"
}

function Write-Banner {
    Write-Host ""
    Write-Host "========================================" -ForegroundColor Cyan
    Write-Host "  Keil C51 Build Tool" -ForegroundColor Cyan
    Write-Host "  编译器: $UV4" -ForegroundColor DarkGray
    Write-Host "  项目:   $ProjectName" -ForegroundColor DarkGray
    Write-Host "  目录:   $ProjectDir" -ForegroundColor DarkGray
    Write-Host "========================================" -ForegroundColor Cyan
    Write-Host ""
}

function Invoke-KeilBuild {
    param(
        [string]$Mode,
        [string]$LogFile
    )

    $args = @("-j0")

    if ($Target) {
        $args += "-t"; $args += $Target
    }
    if ($Clean) {
        $args += "-c"
    }

    switch ($Mode) {
        "build" { $args += "-b" }
        "flash" { $args += "-f" }
    }

    $args += $ProjectName
    $args += "-o"; $args += $LogFile

    Write-Host "[CMD] UV4.exe $($args -join ' ')" -ForegroundColor DarkGray

    $proc = Start-Process -FilePath $UV4 -ArgumentList $args -Wait -NoNewWindow -PassThru -WorkingDirectory $ProjectDir
    return $proc.ExitCode
}

function Test-LicenseLocked {
    param([string]$LogFile)

    if (-not (Test-Path $LogFile)) { return $false }

    $content = Get-Content $LogFile -Raw -ErrorAction SilentlyContinue
    if ($content -match "All Flex licenses are in use" -or
        $content -match "Failed to check out a license") {
        return $true
    }
    return $false
}

function Write-Result {
    param([int]$ExitCode)

    $desc = $ErrorCodes[$ExitCode]
    if (-not $desc) { $desc = "未知错误 ($ExitCode)" }

    $color = if ($ExitCode -eq 0) { "Green" }
             elseif ($ExitCode -eq 1) { "Yellow" }
             else { "Red" }

    Write-Host ""
    Write-Host "========================================" -ForegroundColor $color
    Write-Host "  结果: $desc" -ForegroundColor $color
    Write-Host "  返回码: $ExitCode" -ForegroundColor $color
    Write-Host "========================================" -ForegroundColor $color
    Write-Host ""

    return $ExitCode
}

# ========== 主流程 ==========

Write-Banner

# 列表目标
if ($ListTargets) {
    Write-Host "[INFO] 列出项目目标..." -ForegroundColor Yellow
    $proc = Start-Process -FilePath $UV4 -ArgumentList @("-l", $ProjectName) -Wait -NoNewWindow -PassThru -WorkingDirectory $ProjectDir
    exit $proc.ExitCode
}

# 编译
$logFile = "build_$(Get-Date -Format 'yyyyMMdd_HHmmss').log"
$attempt = 0
$exitCode = 0

do {
    $attempt++
    if ($attempt -gt 1) {
        Write-Host "[RETRY] 第 $attempt / $LicenseRetryMax 次重试..." -ForegroundColor Yellow
        Start-Sleep -Seconds $LicenseRetryWait
    }

    if ($Flash) {
        $exitCode = Invoke-KeilBuild -Mode "flash" -LogFile $logFile
    } else {
        $exitCode = Invoke-KeilBuild -Mode "build" -LogFile $logFile
    }

    if ((Test-LicenseLocked $logFile) -and $attempt -lt $LicenseRetryMax) {
        Write-Host "[WARN] 许可证被占用，等待 $LicenseRetryWait 秒后重试..." -ForegroundColor Yellow
        continue
    }
    break
} while ($true)

if ((Test-LicenseLocked $logFile) -and $attempt -ge $LicenseRetryMax) {
    Write-Host "[FATAL] 重试 $LicenseRetryMax 次后许可证仍然不可用" -ForegroundColor Red
    exit 1
}

Write-Result $exitCode
exit $exitCode
