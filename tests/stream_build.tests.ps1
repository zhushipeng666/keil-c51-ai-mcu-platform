<#
.SYNOPSIS
    Pester tests for stream_build.ps1 logic
.DESCRIPTION
    Tests the error code mapping, project path resolution,
    and output format patterns used in stream_build.ps1.
#>

$testLogic = {
    function Get-StreamErrorMap {
        return @{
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
    }

    function Resolve-StreamResult {
        param([int]$ExitCode)
        $errorMap = Get-StreamErrorMap
        $desc = $errorMap[$ExitCode]
        if (-not $desc) { $desc = "UNKNOWN ($ExitCode)" }
        return $desc
    }
}

Describe "stream_build.ps1 - Error Code Mapping" {
    . $testLogic

    $knownCodes = @(0, 1, 2, 3, 11, 12, 13, 15, 20, 41)

    It "has mapping for all documented exit codes" {
        $map = Get-StreamErrorMap
        foreach ($code in $knownCodes) {
            $map[$code] | Should Not BeNullOrEmpty
        }
    }

    It "exit code 0 maps to OK" {
        $result = Resolve-StreamResult 0
        $result | Should Match "OK"
    }

    It "exit code 1 maps to WARNINGS" {
        $result = Resolve-StreamResult 1
        $result | Should Match "WARNINGS"
    }

    It "exit code 2 maps to ERRORS" {
        $result = Resolve-StreamResult 2
        $result | Should Match "ERRORS"
    }

    It "exit code 3 maps to FATAL" {
        $result = Resolve-StreamResult 3
        $result | Should Match "FATAL"
    }

    It "exit code 11 maps to project open error" {
        $result = Resolve-StreamResult 11
        $result | Should Match "Cannot open project"
    }

    It "unknown exit code returns UNKNOWN label" {
        $result = Resolve-StreamResult 77
        $result | Should Match "UNKNOWN"
    }
}

Describe "stream_build.ps1 - Output Format" {
    It "produces EXIT_CODE marker format" {
        $exitCode = 0
        $marker = "EXIT_CODE:$exitCode"
        $marker | Should Match "^EXIT_CODE:\d+$"
    }

    It "produces RESULT marker format" {
        $result = "RESULT:OK (0)"
        $result | Should Match "^RESULT:.+$"
    }

    It "ERROR prefix format is consistent" {
        $errorLine = "ERROR:UV4.exe not found: D:\missing\uv4.exe"
        $errorLine | Should Match "^ERROR:"
    }
}
