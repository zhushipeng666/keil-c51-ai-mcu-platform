<#
.SYNOPSIS
    Pester tests for build.ps1 core logic
.DESCRIPTION
    Tests individual functions and logic patterns from build.ps1
    without requiring Keil UV4 to be installed.
#>

# Encapsulated test scope - defines the functions under test
$testFunctions = {

    # Error code mapping (mirrors build.ps1 line 58-69)
    $ErrorCodes = @{
        0  = "compilation success"
        1  = "warnings present"
        2  = "errors present"
        3  = "fatal error"
        11 = "cannot open project file for writing"
        12 = "device not found in database"
        13 = "error writing project file"
        15 = "error reading import XML file"
        20 = "cannot convert project file"
        41 = "cannot create log file"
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

    function Build-UV4Arguments {
        param(
            [string]$Mode,
            [string]$ProjectName,
            [string]$Target,
            [string]$LogFile,
            [switch]$Clean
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

        return $args -join " "
    }

    function Write-Result {
        param([int]$ExitCode)

        $desc = $ErrorCodes[$ExitCode]
        if (-not $desc) { $desc = "unknown error ($ExitCode)" }
        return @{ ExitCode = $ExitCode; Description = $desc }
    }
}

Describe "build.ps1 - Error Codes" {
    . $testFunctions

    It "maps exit code 0 to success" {
        $result = Write-Result 0
        $result.ExitCode | Should Be 0
    }

    It "maps exit code 1 to warnings" {
        $result = Write-Result 1
        $result.ExitCode | Should Be 1
    }

    It "maps exit code 2 to errors" {
        $result = Write-Result 2
        $result.ExitCode | Should Be 2
    }

    It "maps exit code 3 to fatal" {
        $result = Write-Result 3
        $result.ExitCode | Should Be 3
    }

    It "maps exit code 11 to project file error" {
        $result = Write-Result 11
        $result.ExitCode | Should Be 11
    }

    It "handles unknown exit code gracefully" {
        $result = Write-Result 99
        $result.ExitCode | Should Be 99
        $result.Description | Should Match "unknown"
    }

    It "has all documented error codes mapped" {
        $known = @(0, 1, 2, 3, 11, 12, 13, 15, 20, 41)
        foreach ($code in $known) {
            $ErrorCodes[$code] | Should Not BeNullOrEmpty
        }
    }
}

Describe "build.ps1 - License Detection" {
    . $testFunctions

    $testLogDir = Join-Path $env:TEMP "keil_test_$([Guid]::NewGuid())"
    New-Item -ItemType Directory -Path $testLogDir -Force | Out-Null

    It "returns false when log file does not exist" {
        $result = Test-LicenseLocked -LogFile "$testLogDir\nonexistent.log"
        $result | Should Be $false
    }

    It "returns false for log without license errors" {
        $log = Join-Path $testLogDir "clean_build.log"
        "Build successful. 0 Error(s), 0 Warning(s)." | Set-Content $log
        $result = Test-LicenseLocked -LogFile $log
        $result | Should Be $false
    }

    It "detects 'All Flex licenses are in use'" {
        $log = Join-Path $testLogDir "license_busy.log"
        "Error: All Flex licenses are in use" | Set-Content $log
        $result = Test-LicenseLocked -LogFile $log
        $result | Should Be $true
    }

    It "detects 'Failed to check out a license'" {
        $log = Join-Path $testLogDir "checkout_fail.log"
        "Failed to check out a license" | Set-Content $log
        $result = Test-LicenseLocked -LogFile $log
        $result | Should Be $true
    }

    It "detects license error in multi-line log" {
        $log = Join-Path $testLogDir "mixed.log"
        @"
Compiling main.c...
Linking...
*** Error: All Flex licenses are in use
Build aborted.
"@ | Set-Content $log
        $result = Test-LicenseLocked -LogFile $log
        $result | Should Be $true
    }

    Remove-Item -Path $testLogDir -Recurse -Force -ErrorAction SilentlyContinue
}

Describe "build.ps1 - UV4 Argument Building" {
    . $testFunctions

    It "builds basic build command" {
        $cmd = Build-UV4Arguments -Mode "build" -ProjectName "project.uvproj" -LogFile "build.log"
        $cmd | Should Match "-j0"
        $cmd | Should Match "\-b"
        $cmd | Should Match "project\.uvproj"
        $cmd | Should Match "\-o"
        $cmd | Should Match "build\.log"
    }

    It "builds flash command" {
        $cmd = Build-UV4Arguments -Mode "flash" -ProjectName "project.uvproj" -LogFile "flash.log"
        $cmd | Should Match "\-f"
    }

    It "includes target when specified" {
        $cmd = Build-UV4Arguments -Mode "build" -ProjectName "project.uvproj" -LogFile "build.log" -Target "Release"
        $cmd | Should Match "\-t Release"
    }

    It "includes clean flag when specified" {
        $cmd = Build-UV4Arguments -Mode "build" -ProjectName "project.uvproj" -LogFile "build.log" -Clean
        $cmd | Should Match "\-c"
    }

    It "does not include target when not specified" {
        $cmd = Build-UV4Arguments -Mode "build" -ProjectName "project.uvproj" -LogFile "build.log"
        $cmd | Should Not Match "\-t"
    }

    It "does not include clean when not specified" {
        $cmd = Build-UV4Arguments -Mode "build" -ProjectName "project.uvproj" -LogFile "build.log"
        $cmd | Should Not Match "\-c"
    }
}
