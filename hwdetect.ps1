param()

$adapters = @()

try {
    $devices = Get-WmiObject Win32_PnPEntity | Where-Object {
        $_.Name -ne $null -and $_.PNPDeviceID -ne $null
    }

    $patterns = @(
        @{ pattern = 'CH340|CH341'; name = 'CH340/CH341' },
        @{ pattern = 'CP2102'; name = 'CP2102' },
        @{ pattern = 'CP210[0-9]'; name = 'CP210x' },
        @{ pattern = 'PL2303'; name = 'PL2303' },
        @{ pattern = 'FT232|FT231|FT2232'; name = 'FT232' },
        @{ pattern = 'USB\\VID_10C4'; name = 'CP210x (Silicon Labs)' },
        @{ pattern = 'USB\\VID_1A86'; name = 'CH340/CH341 (QinHeng)' }
    )

    foreach ($dev in $devices) {
        $id = $dev.PNPDeviceID
        $name = $dev.Name
        $matched = $false
        $adapter = 'Unknown'

        foreach ($p in $patterns) {
            if ($id -match $p.pattern -or $name -match $p.pattern) {
                $adapter = $p.name
                $matched = $true
                break
            }
        }

        if (-not $matched -and ($name -match 'USB.*SER|SER.*USB|COM\d+|Serial')) {
            $adapter = 'USB-SERIAL'
            $matched = $true
        }

        if (-not $matched) { continue }

        $vid = ''
        $pid = ''
        if ($id -match 'VID_([0-9A-F]{4})') { $vid = $matches[1] }
        if ($id -match 'PID_([0-9A-F]{4})') { $pid = $matches[1] }

        $port = ''
        if ($name -match '\((COM\d+)\)') {
            $port = $matches[1]
        }

        if (-not $port) {
            try {
                $comports = Get-WmiObject Win32_SerialPort | Where-Object { $_.PNPDeviceID -eq $id }
                if ($comports) { $port = $comports.DeviceID }
            } catch {}
        }

        $adapters += @{
            port        = $port
            adapter     = $adapter
            description = $name
            vid         = $vid
            pid         = $pid
        }
    }
} catch {
    Write-Output "[]"
    exit 0
}

$json = ConvertTo-Json -InputObject @($adapters) -Compress
Write-Output $json
