<#
.SYNOPSIS
    Pester tests for config.psd1 validation
.DESCRIPTION
    Validates the configuration file structure, required keys, and value types.
#>

Describe "config.psd1" {
    $configPath = Join-Path $PSScriptRoot "..\config.psd1"

    Context "File Validation" {
        It "config.psd1 exists" {
            Test-Path $configPath | Should Be $true
        }

        It "config.psd1 can be imported as PowerShell data file" {
            { Import-PowerShellDataFile $configPath } | Should Not Throw
        }
    }

    $cfg = Import-PowerShellDataFile $configPath

    Context "Required Keys" {
        It "has UV4Path" {
            ($cfg.UV4Path -ne $null -and $cfg.UV4Path -ne '') | Should Be $true
        }

        It "has ProjectPath" {
            ($cfg.ProjectPath -ne $null -and $cfg.ProjectPath -ne '') | Should Be $true
        }

        It "has ProjectFile" {
            ($cfg.ProjectFile -ne $null -and $cfg.ProjectFile -ne '') | Should Be $true
        }

        It "has LicenseRetryMax" {
            ($cfg['LicenseRetryMax'] -ne $null) | Should Be $true
        }

        It "has LicenseRetryWait" {
            ($cfg['LicenseRetryWait'] -ne $null) | Should Be $true
        }

        It "has OutputDir" {
            ($cfg.OutputDir -ne $null -and $cfg.OutputDir -ne '') | Should Be $true
        }
    }

    Context "Value Types and Constraints" {
        It "UV4Path ends with UV4.exe" {
            $cfg.UV4Path | Should Match "UV4\.exe$"
        }

        It "ProjectFile ends with .uvproj" {
            $cfg.ProjectFile | Should Match "\.uvproj$"
        }

        It "LicenseRetryMax is a positive integer" {
            $cfg['LicenseRetryMax'] -gt 0 | Should Be $true
        }

        It "LicenseRetryWait is a positive integer" {
            $cfg['LicenseRetryWait'] -gt 0 | Should Be $true
        }

        It "OutputDir is a non-empty string" {
            $cfg.OutputDir -is [string] | Should Be $true
            $cfg.OutputDir.Length -gt 0 | Should Be $true
        }
    }
}
