@{
    # Keil C51 UV4.exe path
    UV4Path       = "D:\Keil5_C51\UV4\UV4.exe"

    # Default project directory
    ProjectPath   = "E:\keil_c51_build\demo"

    # Default project filename
    ProjectFile   = "project.uvproj"

    # License retry parameters
    LicenseRetryMax   = 10
    LicenseRetryWait  = 60

    # Build output directory (relative to ProjectPath)
    OutputDir     = "out"

    # Log and snapshot directories
    LogDir        = "logs"
    SnapshotDir   = "snapshots"

    # Hardware defaults
    DefaultChip   = "stc89c52rc"
    DefaultPort   = "auto"
    BurnTool      = "stcgal"
    PythonPath    = "python"

    # AI configuration
    OpenCodePath  = "opencode"
    AiMode        = "open"
    AiAllowProjectWrite = $true
    AiAllowToolEdit     = $true
    AiMaxRepairRounds   = 3
}