<#
.SYNOPSIS
    Keil C51 快速烧录脚本
.DESCRIPTION
    对指定项目执行烧录（Flash Download）
.EXAMPLE
    .\flash.ps1
    .\flash.ps1 -Project "E:\my51\led.uvproj"
#>
param(
    [string]$Project,
    [string]$Target
)

$args = @()
if ($Project) { $args += "-Project"; $args += $Project }
if ($Target) { $args += "-Target"; $args += $Target }

& "$PSScriptRoot\build.ps1" -Flash @args
