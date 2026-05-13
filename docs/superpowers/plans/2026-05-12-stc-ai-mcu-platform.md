# STC AI MCU Platform Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Upgrade Keil C51 build tool to an AI-driven MCU platform with USB-TTL detection, STC/AT89C51 chip auto-detection/burning, and opencode-powered C code generation.

**Architecture:** Four new engine modules (hwdetect.ps1, burn.py, agent/generate.js with per-chip templates, CLI wrappers) connected through server.js HTTP/SSE API, with an updated web dashboard UI for device status and AI chat. All SSE-progress-aware, all TDD-verified.

**Tech Stack:** Node.js (HTTP/SSE server), PowerShell 5.1 (WMI, CLI), Python 3 + stcgal (chip flashing), opencode CLI (AI code gen), Pester 3.x (PowerShell tests), node:test (JS tests)

---

## File Structure

```
keil_c51_build/
  hwdetect.ps1           [NEW] WMI USB-TTL scanner, JSON stdout
  burn.py                [NEW] stcgal wrapper (detect/flash/info)
  detect.ps1             [NEW] CLI: scan USB + chip
  burn.ps1               [NEW] CLI: burn hex to chip
  ai-gen.ps1             [NEW] CLI: AI code generation
  ai-build.ps1           [NEW] CLI: full auto pipeline
  agent/
    generate.js          [NEW] opencode child-process orchestrator
    templates/
      chips/
        stc89c52rc/
          reg.h          [NEW] STC89C52RC SFR definitions
          project.uvproj.tmpl [NEW]
        at89c51/
          reg.h          [NEW] AT89C51 SFR definitions
          project.uvproj.tmpl [NEW]
  server.js              [MOD] +4 endpoints, extended HTML dashboard
  config.psd1            [MOD] +burn config keys
  tests/
    hwdetect.tests.ps1   [NEW]
    burn.tests.ps1       [NEW]
  build.ps1              [KEEP]
  stream_build.ps1       [KEEP]
  flash.ps1              [KEEP]
```

---

## Phase 1: Hardware Detection

### Task 1: Create hwdetect.ps1

**Files:**
- Create: `hwdetect.ps1`

- [ ] **Step 1: Write hwdetect.ps1**

```powershell
<#
.SYNOPSIS
    Scan USB-TTL serial adapters via WMI
.DESCRIPTION
    Queries Win32_PnPEntity for known USB-UART chips.
    Outputs JSON array to stdout.
.EXAMPLE
    .\hwdetect.ps1
    [{"com":"COM3","chip":"CH340","desc":"USB-SERIAL CH340 (COM3)","vid":"1A86","pid":"7523"}]
#>

$ErrorActionPreference = "Stop"

$chipPatterns = @(
    @{Pattern='CH340'; Name='CH340'},
    @{Pattern='CH341'; Name='CH341'},
    @{Pattern='PL2303'; Name='PL2303'},
    @{Pattern='CP210';  Name='CP210x'},
    @{Pattern='FT232';  Name='FT232'},
    @{Pattern='USB-SERIAL'; Name='USB-TTL'}
)

function Get-COMPort {
    try {
        Get-CimInstance Win32_SerialPort | Select-Object DeviceID, Name
    } catch {
        @()
    }
}

function Get-USBDevices {
    try {
        $pnp = Get-CimInstance Win32_PnPEntity | Where-Object { $_.Name -and $_.Status -eq 'OK' }
        $results = @()

        foreach ($chip in $chipPatterns) {
            $matches = $pnp | Where-Object { $_.Name -match $chip.Pattern }
            foreach ($dev in $matches) {
                $vid = $pid = $null
                if ($dev.PNPDeviceID) {
                    if ($dev.PNPDeviceID -match 'VID_([0-9A-F]{4}).*PID_([0-9A-F]{4})') {
                        $vid = $Matches[1]; $pid = $Matches[2]
                    }
                }
                $results += [PSCustomObject]@{
                    Name        = $dev.Name
                    Chip        = $chip.Name
                    VID         = $vid
                    PID         = $pid
                }
            }
        }
        $results
    } catch {
        @()
    }
}

function Get-COMPortByDevice {
    $comPorts = Get-COMPort
    $usbDevs  = Get-USBDevices

    $output = @()

    foreach ($com in $comPorts) {
        $portNum = if ($com.DeviceID -match 'COM(\d+)') { "COM$($Matches[1])" } else { $com.DeviceID }

        $matched = $null
        foreach ($usb in $usbDevs) {
            $comName = $com.Name -replace '\s*\(COM\d+\)', ''
            $usbName = $usb.Name
            if ($comName -eq $usbName -or $comName -like "*$($usbName)*" -or $usbName -like "*$comName*") {
                $matched = $usb
                break
            }
        }

        if ($matched) {
            $output += [PSCustomObject]@{
                com  = $portNum
                chip = $matched.Chip
                desc = $matched.Name
                vid  = $matched.VID
                pid  = $matched.PID
            }
        }
    }

    ConvertTo-Json -InputObject @($output) -Compress
}

Get-COMPortByDevice
```

- [ ] **Step 2: Verify hwdetect.ps1 runs without error**

```
powershell -ExecutionPolicy Bypass -File hwdetect.ps1
```

Expected: JSON array output (empty `[]` if no USB-TTL attached, or device entries)

- [ ] **Step 3: Commit**

```
git add hwdetect.ps1
git commit -m "feat: add USB-TTL hardware detection via WMI"
```

---

### Task 2: Create hwdetect tests

**Files:**
- Create: `tests/hwdetect.tests.ps1`

- [ ] **Step 1: Write test file**

```powershell
Describe "hwdetect.ps1" {
    Context "Script Structure" {
        It "script file exists" {
            $path = Join-Path $PSScriptRoot "..\hwdetect.ps1"
            Test-Path $path | Should Be $true
        }
    }

    Context "Output Format" {
        It "produces valid JSON array" {
            $result = & "$PSScriptRoot\..\hwdetect.ps1" 2>$null
            { $result | ConvertFrom-Json } | Should Not Throw
        }

        It "JSON is an array" {
            $result = & "$PSScriptRoot\..\hwdetect.ps1" 2>$null
            $obj = $result | ConvertFrom-Json
            $obj -is [array] | Should Be $true
        }

        It "device entries have required keys" {
            $result = & "$PSScriptRoot\..\hwdetect.ps1" 2>$null
            $obj = $result | ConvertFrom-Json
            if ($obj.Count -gt 0) {
                $obj[0].com  | Should Not BeNullOrEmpty
                $obj[0].chip | Should Not BeNullOrEmpty
                $obj[0].desc | Should Not BeNullOrEmpty
            }
        }
    }
}
```

- [ ] **Step 2: Run test**

```
Invoke-Pester tests/hwdetect.tests.ps1
```

Expected: All pass

- [ ] **Step 3: Commit**

```
git add tests/hwdetect.tests.ps1
git commit -m "test: add hwdetect.ps1 validation tests"
```

---

### Task 3: Add /api/devices endpoint to server.js

**Files:**
- Modify: `server.js` (insert new route before "Static files" section)
- Modify: `tests/server.test.js` (add device endpoint tests)

- [ ] **Step 1: Add endpoint in server.js**

In `server.js`, insert AFTER the `/api/config` POST handler and BEFORE `// Static files`:

```javascript
    // Devices endpoint
    if (req.url === '/api/devices' && req.method === 'GET') {
        const scriptPath = path.join(SCRIPT_DIR, 'hwdetect.ps1')
        const proc = spawn('powershell.exe', [
            '-ExecutionPolicy', 'Bypass',
            '-File', scriptPath
        ], { stdio: ['pipe', 'pipe', 'pipe'] })
        let stdout = ''
        let stderr = ''
        proc.stdout.on('data', d => { stdout += d.toString() })
        proc.stderr.on('data', d => { stderr += d.toString() })
        proc.on('close', () => {
            try {
                res.writeHead(200, { 'Content-Type': 'application/json' })
                res.end(stdout.trim() || '[]')
            } catch {
                res.writeHead(200, { 'Content-Type': 'application/json' })
                res.end('[]')
            }
        })
        proc.on('error', () => {
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end('[]')
        })
        return
    }
```

- [ ] **Step 2: Add test to server.test.js**

Add inside the `describe('Server - Build & Flash Endpoints', ...)` block before its closing (after the cancel test):

```javascript
describe('Server - Device Detection', () => {
    it('GET /api/devices returns JSON array', async () => {
        const res = await fetch('GET', '/api/devices')
        assert.strictEqual(res.status, 200)
        const arr = JSON.parse(res.body)
        assert.ok(Array.isArray(arr))
    })
})
```

- [ ] **Step 3: Run full test suite**

```
node --test tests/server.test.js
Invoke-Pester tests/
```

Expected: All pass (server.test.js: 20 tests, Pester: 44 tests)

- [ ] **Step 4: Commit**

```
git add server.js tests/server.test.js
git commit -m "feat: add /api/devices endpoint for USB-TTL detection"
```

---

## Phase 2: Chip Detection & Burning

### Task 4: Create burn.py

**Files:**
- Create: `burn.py`
- Create: `requirements.txt`

- [ ] **Step 1: Write requirements.txt**

```
stcgal>=1.10
pyserial>=3.5
```

- [ ] **Step 2: Write burn.py**

```python
#!/usr/bin/env python3
"""STC MCU chip detection and burning via stcgal."""
import sys
import json
import subprocess
import argparse
import serial.tools.list_ports

STCGAL_CMD = "stcgal"
DETECT_TIMEOUT = 5


def find_ports():
    ports = serial.tools.list_ports.comports()
    return [p.device for p in ports]


def detect_chip(port=None, timeout=DETECT_TIMEOUT):
    if port and port != "auto":
        return _try_handshake(port, timeout)
    for p in find_ports():
        result = _try_handshake(p, timeout)
        if result["found"]:
            return result
    return {"found": False, "error": "no STC chip detected on any port"}


def _try_handshake(port, timeout):
    try:
        proc = subprocess.run(
            [STCGAL_CMD, "-P", port, "--protocol", "auto"],
            capture_output=True, text=True, timeout=timeout
        )
        output = proc.stdout + proc.stderr
        chip = _parse_chip_model(output)
        if chip:
            return {
                "found": True,
                "com": port,
                "chip": chip,
                "magic": _parse_magic(output),
                "protocol": _parse_protocol(output),
            }
        return {"found": False, "com": port, "error": "no STC response"}
    except subprocess.TimeoutExpired:
        return {"found": False, "com": port, "error": "timeout"}
    except FileNotFoundError:
        return {"found": False, "error": f"stcgal not installed. Run: pip install stcgal"}
    except Exception as e:
        return {"found": False, "com": port, "error": str(e)}


def _parse_chip_model(output):
    import re
    m = re.search(r'(STC\w+|IAP\w+|IRC\w+)', output)
    return m.group(1) if m else None


def _parse_magic(output):
    import re
    m = re.search(r'Magic:\s*([A-Fa-f0-9]+)', output)
    return m.group(1) if m else None


def _parse_protocol(output):
    import re
    m = re.search(r'Protocol:\s*(\S+)', output)
    return m.group(1) if m else None


def flash_chip(port, hex_file, timeout=120):
    try:
        proc = subprocess.run(
            [STCGAL_CMD, "-P", port, "--protocol", "auto", hex_file],
            capture_output=True, text=True, timeout=timeout
        )
        return {
            "ok": proc.returncode == 0,
            "output": proc.stdout + proc.stderr,
        }
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": "flash timeout"}
    except Exception as e:
        return {"ok": False, "error": str(e)}


def chip_info(port):
    result = _try_handshake(port, DETECT_TIMEOUT)
    return result


def main():
    parser = argparse.ArgumentParser(description="STC MCU tool")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("detect", help="auto-detect connected STC chip")
    p_flash = sub.add_parser("flash", help="flash hex to chip")
    p_flash.add_argument("--port", required=True)
    p_flash.add_argument("--hex", required=True)
    p_info = sub.add_parser("info", help="read chip information")
    p_info.add_argument("--port", required=True)

    args = parser.parse_args()

    if args.command == "detect":
        result = detect_chip()
    elif args.command == "flash":
        result = flash_chip(args.port, args.hex)
    elif args.command == "info":
        result = chip_info(args.port)

    print(json.dumps(result))
    sys.exit(0 if result.get("ok", result.get("found", False)) else 1)


if __name__ == "__main__":
    main()
```

- [ ] **Step 3: Commit**

```
git add burn.py requirements.txt
git commit -m "feat: add burn.py stcgal wrapper for chip detect/flash"
```

---

### Task 5: Add /api/detect and /api/burn endpoints to server.js

**Files:**
- Modify: `server.js` (insert new routes after /api/devices)
- Modify: `tests/server.test.js` (add tests)

- [ ] **Step 1: Add /api/detect endpoint**

Insert after `/api/devices` handler:

```javascript
    // Chip detect endpoint
    if (req.url === '/api/detect' && req.method === 'POST') {
        const scriptPath = path.join(SCRIPT_DIR, 'burn.py')
        const proc = spawn('python', [scriptPath, 'detect'], {
            stdio: ['pipe', 'pipe', 'pipe']
        })
        let stdout = ''
        proc.stdout.on('data', d => { stdout += d.toString() })
        proc.on('close', () => {
            try {
                const data = JSON.parse(stdout.trim())
                broadcast({ type: 'chip_detect', data })
                res.writeHead(200, { 'Content-Type': 'application/json' })
                res.end(stdout.trim())
            } catch {
                res.writeHead(500, { 'Content-Type': 'application/json' })
                res.end(JSON.stringify({ found: false, error: 'parse error' }))
            }
        })
        proc.on('error', () => {
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ found: false, error: 'python not available' }))
        })
        return
    }

    // Burn endpoint
    if (req.url === '/api/burn' && req.method === 'POST') {
        if (runningProcess) {
            res.writeHead(409, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'already running' }))
            return
        }
        let body = ''
        req.on('data', c => body += c)
        req.on('end', () => {
            let params
            try { params = JSON.parse(body) } catch {
                res.writeHead(400); res.end(JSON.stringify({error:'invalid JSON'})); return
            }
            const port = params.port || 'auto'
            const cfg = parseConfig()
            const hexPath = params.hex || path.join(cfg.projectDir, cfg.outputDir || 'out', 'project.hex')
            const scriptPath = path.join(SCRIPT_DIR, 'burn.py')
            broadcast({ type: 'status', status: 'running', text: '烧录中...' })
            broadcast({ type: 'clear' })
            broadcast({ type: 'log', line: `[INFO] 烧录 ${hexPath} 到 ${port}...` })
            runningProcess = spawn('python', [scriptPath, 'flash', '--port', port, '--hex', hexPath], {
                stdio: ['pipe', 'pipe', 'pipe']
            })
            let stdout = ''
            runningProcess.stdout.on('data', d => {
                const s = d.toString()
                stdout += s
                s.split('\n').forEach(line => {
                    if (line.trim()) broadcast({ type: 'log', line: line.trim() })
                })
            })
            runningProcess.stderr.on('data', d => {
                d.toString().split('\n').forEach(line => {
                    if (line.trim()) broadcast({ type: 'log', line: line.trim(), level: 'warn' })
                })
            })
            runningProcess.on('close', code => {
                runningProcess = null
                const status = code === 0 ? 'success' : 'error'
                broadcast({ type: 'status', status, text: code === 0 ? '烧录完成' : '烧录失败' })
                broadcast({ type: 'done', code })
            })
            runningProcess.on('error', err => {
                runningProcess = null
                broadcast({ type: 'log', line: `[FATAL] ${err.message}`, level: 'error' })
                broadcast({ type: 'status', status: 'error', text: err.message })
            })
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: true }))
        })
        return
    }
```

- [ ] **Step 2: Add tests to server.test.js**

Add after the Device Detection describe block:

```javascript
describe('Server - Chip Detection', () => {
    it('POST /api/detect returns JSON with found field', async () => {
        const res = await fetch('POST', '/api/detect')
        assert.strictEqual(res.status, 200)
        const data = JSON.parse(res.body)
        assert.ok('found' in data)
    })
})

describe('Server - Burn Endpoint', () => {
    it('POST /api/burn returns ok when hex does not exist', async () => {
        const res = await fetch('POST', '/api/burn', { port: 'COM99' })
        assert.strictEqual(res.status, 200)
        assert.ok(res.body.ok)
    })
})
```

- [ ] **Step 3: Run tests**

```
node --test tests/server.test.js
```

Expected: All pass (22 tests)

- [ ] **Step 4: Commit**

```
git add server.js tests/server.test.js
git commit -m "feat: add /api/detect and /api/burn endpoints"
```

---

## Phase 3: AI Code Generation

### Task 6: Create register header templates

**Files:**
- Create: `agent/templates/chips/stc89c52rc/reg.h`
- Create: `agent/templates/chips/at89c51/reg.h`

- [ ] **Step 1: Create stc89c52rc/reg.h**

```c
#ifndef __STC89C52RC_REG_H__
#define __STC89C52RC_REG_H__

/* Ports */
sfr P0 = 0x80; sbit P0_0 = P0^0; sbit P0_1 = P0^1; sbit P0_2 = P0^2; sbit P0_3 = P0^3;
sbit P0_4 = P0^4; sbit P0_5 = P0^5; sbit P0_6 = P0^6; sbit P0_7 = P0^7;
sfr P1 = 0x90; sbit P1_0 = P1^0; sbit P1_1 = P1^1; sbit P1_2 = P1^2; sbit P1_3 = P1^3;
sbit P1_4 = P1^4; sbit P1_5 = P1^5; sbit P1_6 = P1^6; sbit P1_7 = P1^7;
sfr P2 = 0xA0; sbit P2_0 = P2^0; sbit P2_1 = P2^1; sbit P2_2 = P2^2; sbit P2_3 = P2^3;
sbit P2_4 = P2^4; sbit P2_5 = P2^5; sbit P2_6 = P2^6; sbit P2_7 = P2^7;
sfr P3 = 0xB0; sbit P3_0 = P3^0; sbit P3_1 = P3^1; sbit P3_2 = P3^2; sbit P3_3 = P3^3;
sbit P3_4 = P3^4; sbit P3_5 = P3^5; sbit P3_6 = P3^6; sbit P3_7 = P3^7;

/* Timers */
sfr TCON = 0x88; sbit TF1 = TCON^7; sbit TR1 = TCON^6; sbit TF0 = TCON^5; sbit TR0 = TCON^4;
sbit IE1 = TCON^3; sbit IT1 = TCON^2; sbit IE0 = TCON^1; sbit IT0 = TCON^0;
sfr TMOD = 0x89;
sfr TL0  = 0x8A; sfr TL1 = 0x8B; sfr TH0 = 0x8C; sfr TH1 = 0x8D;

/* Serial */
sfr SCON = 0x98; sbit SM0 = SCON^7; sbit SM1 = SCON^6; sbit SM2 = SCON^5;
sbit REN = SCON^4; sbit TB8 = SCON^3; sbit RB8 = SCON^2; sbit TI = SCON^1; sbit RI = SCON^0;
sfr SBUF = 0x99;

/* Interrupts */
sfr IE = 0xA8; sbit EA = IE^7; sbit ET2 = IE^5; sbit ES = IE^4; sbit ET1 = IE^3;
sbit EX1 = IE^2; sbit ET0 = IE^1; sbit EX0 = IE^0;
sfr IP = 0xB8; sbit PT2 = IP^5; sbit PS = IP^4; sbit PT1 = IP^3; sbit PX1 = IP^2;
sbit PT0 = IP^1; sbit PX0 = IP^0;
sfr PCON = 0x87;

/* STC extensions */
sfr AUXR  = 0x8E;
sfr AUXR1 = 0xA2;
sfr P4    = 0xE8;
sfr XICON = 0xC0;
sfr IPH   = 0xB7;

/* Timer 2 (STC89C52RC only) */
sfr T2CON = 0xC8; sbit TF2 = T2CON^7; sbit EXF2 = T2CON^6; sbit RCLK = T2CON^5;
sbit TCLK = T2CON^4; sbit EXEN2 = T2CON^3; sbit TR2 = T2CON^2; sbit C_T2 = T2CON^1;
sbit CP_RL2 = T2CON^0;
sfr T2MOD = 0xC9; sfr RCAP2L = 0xCA; sfr RCAP2H = 0xCB; sfr TL2 = 0xCC; sfr TH2 = 0xCD;

#endif
```

- [ ] **Step 2: Create at89c51/reg.h**

```c
#ifndef __AT89C51_REG_H__
#define __AT89C51_REG_H__

/* Ports */
sfr P0 = 0x80; sbit P0_0 = P0^0; sbit P0_1 = P0^1; sbit P0_2 = P0^2; sbit P0_3 = P0^3;
sbit P0_4 = P0^4; sbit P0_5 = P0^5; sbit P0_6 = P0^6; sbit P0_7 = P0^7;
sfr P1 = 0x90; sbit P1_0 = P1^0; sbit P1_1 = P1^1; sbit P1_2 = P1^2; sbit P1_3 = P1^3;
sbit P1_4 = P1^4; sbit P1_5 = P1^5; sbit P1_6 = P1^6; sbit P1_7 = P1^7;
sfr P2 = 0xA0; sbit P2_0 = P2^0; sbit P2_1 = P2^1; sbit P2_2 = P2^2; sbit P2_3 = P2^3;
sbit P2_4 = P2^4; sbit P2_5 = P2^5; sbit P2_6 = P2^6; sbit P2_7 = P2^7;
sfr P3 = 0xB0; sbit P3_0 = P3^0; sbit P3_1 = P3^1; sbit P3_2 = P3^2; sbit P3_3 = P3^3;
sbit P3_4 = P3^4; sbit P3_5 = P3^5; sbit P3_6 = P3^6; sbit P3_7 = P3^7;

/* Timers */
sfr TCON = 0x88; sbit TF1 = TCON^7; sbit TR1 = TCON^6; sbit TF0 = TCON^5; sbit TR0 = TCON^4;
sbit IE1 = TCON^3; sbit IT1 = TCON^2; sbit IE0 = TCON^1; sbit IT0 = TCON^0;
sfr TMOD = 0x89;
sfr TL0  = 0x8A; sfr TL1 = 0x8B; sfr TH0 = 0x8C; sfr TH1 = 0x8D;

/* Serial */
sfr SCON = 0x98; sbit SM0 = SCON^7; sbit SM1 = SCON^6; sbit SM2 = SCON^5;
sbit REN = SCON^4; sbit TB8 = SCON^3; sbit RB8 = SCON^2; sbit TI = SCON^1; sbit RI = SCON^0;
sfr SBUF = 0x99;

/* Interrupts */
sfr IE = 0xA8; sbit EA = IE^7; sbit ES = IE^4; sbit ET1 = IE^3;
sbit EX1 = IE^2; sbit ET0 = IE^1; sbit EX0 = IE^0;
sfr IP = 0xB8; sbit PS = IP^4; sbit PT1 = IP^3; sbit PX1 = IP^2;
sbit PT0 = IP^1; sbit PX0 = IP^0;
sfr PCON = 0x87;

#endif
```

- [ ] **Step 3: Commit**

```
git add agent/templates/chips/stc89c52rc/reg.h agent/templates/chips/at89c51/reg.h
git commit -m "feat: add register definition headers for STC89C52RC and AT89C51"
```

---

### Task 7: Create project templates

**Files:**
- Create: `agent/templates/chips/stc89c52rc/project.uvproj.tmpl`
- Create: `agent/templates/chips/at89c51/project.uvproj.tmpl`

- [ ] **Step 1: Create stc89c52rc project template**

```xml
<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<Project xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="project_projx.xsd">
  <SchemaVersion>2.1</SchemaVersion>
  <Header>### uVision Project, (C) Keil Software</Header>
  <Targets>
    <Target>
      <TargetName>Target 1</TargetName>
      <ToolsetNumber>0x4</ToolsetNumber>
      <ToolsetName>Keil C51</ToolsetName>
      <TargetOption>
        <TargetCommonOption>
          <Device>STC89C52RC</Device>
          <Vendor>STC</Vendor>
          <Cpu>IRAM(0-0xFF) IROM(0-0x1FFF) CLOCK(12000000)</Cpu>
          <FlashUtilSpec></FlashUtilSpec>
          <StartupFile></StartupFile>
          <FlashDriverDll>UL2CM3(-S0 -C0 -P0 -FD20000000 -FC1000)</FlashDriverDll>
          <DeviceId>0</DeviceId>
          <RegisterFile>STC\STC89C52RC.H</RegisterFile>
          <MemoryEnv></MemoryEnv>
          <Cmp></Cmp>
          <Asm></Asm>
          <Linker></Linker>
          <OHString></OHString>
          <InfinionOptionDll></InfinionOptionDll>
          <SLE66CMisc></SLE66CMisc>
          <SLE66AMisc></SLE66AMisc>
          <SLE66LinkerMisc></SLE66LinkerMisc>
          <SFDFile></SFDFile>
          <bCustSvd>0</bCustSvd>
          <UseEnv>0</UseEnv>
          <BinPath></BinPath>
          <IncludePath></IncludePath>
          <LibPath></LibPath>
          <RegisterFilePath></RegisterFilePath>
          <DBRegisterFilePath></DBRegisterFilePath>
          <TargetStatus>
            <Error>0</Error>
            <ExitCodeStop>0</ExitCodeStop>
            <ButtonStop>0</ButtonStop>
            <NotGenerated>0</NotGenerated>
            <InvalidFlash>1</InvalidFlash>
          </TargetStatus>
          <OutputDirectory>out\</OutputDirectory>
          <OutputName>project</OutputName>
          <CreateExecutable>1</CreateExecutable>
          <CreateLib>0</CreateLib>
          <CreateHexFile>1</CreateHexFile>
          <DebugInformation>1</DebugInformation>
          <BrowseInformation>1</BrowseInformation>
          <ListingPath>out\</ListingPath>
          <HexFormatSelection>1</HexFormatSelection>
          <Merge32K>0</Merge32K>
          <CreateBatchFile>0</CreateBatchFile>
          <BeforeCompile>
            <RunUserProg1>0</RunUserProg1>
            <RunUserProg2>0</RunUserProg2>
            <UserProg1Name></UserProg1Name>
            <UserProg2Name></UserProg2Name>
            <UserProg1Dos16Mode>0</UserProg1Dos16Mode>
            <UserProg2Dos16Mode>0</UserProg2Dos16Mode>
          </BeforeCompile>
          <BeforeMake>
            <RunUserProg1>0</RunUserProg1>
            <RunUserProg2>0</RunUserProg2>
          </BeforeMake>
          <AfterMake>
            <RunUserProg1>0</RunUserProg1>
            <RunUserProg2>0</RunUserProg2>
          </AfterMake>
          <SelectedForBatchBuild>1</SelectedForBatchBuild>
        </TargetCommonOption>
        <CommonProperty>
          <UseCPPCompiler>0</UseCPPCompiler>
          <RVCTCodeConst>0</RVCTCodeConst>
          <RVCTZI>0</RVCTZI>
          <RVCTOtherData>0</RVCTOtherData>
          <ModuleSelection>0</ModuleSelection>
          <IncludeInBuild>1</IncludeInBuild>
          <AlwaysBuild>0</AlwaysBuild>
          <GenerateAssemblyFile>0</GenerateAssemblyFile>
          <AssembleAssemblyFile>0</AssembleAssemblyFile>
          <PublicsOnly>0</PublicsOnly>
          <StopOnExitCode>0</StopOnExitCode>
          <CustomArgument></CustomArgument>
          <IncludeLibraryModules></IncludeLibraryModules>
          <ComprImg>1</ComprImg>
        </CommonProperty>
        <DllOption>
          <SimDllName>S8051.DLL</SimDllName>
          <SimDllArguments>-pC52</SimDllArguments>
        </DllOption>
        <C51>
          <MemoryModel>2</MemoryModel>
          <CodeRomSize>3</CodeRomSize>
          <InterruptVectors>8</InterruptVectors>
          <Optimize>8</Optimize>
          <Define>__UVISION__</Define>
          <Include>..\agent\templates\chips\stc89c52rc</Include>
        </C51>
      </TargetOption>
      <Groups>
        <Group>
          <GroupName>Source</GroupName>
          <Files>
            <File>
              <FileName>main.c</FileName>
              <FileType>1</FileType>
            </File>
          </Files>
        </Group>
      </Groups>
    </Target>
  </Targets>
</Project>
```

- [ ] **Step 2: Create at89c51 project template**

Same as above but with these replacements:
- `<Device>AT89C51</Device>`
- `<Vendor>Atmel</Vendor>`
- `<Cpu>IRAM(0-0x7F) IROM(0-0xFFF) CLOCK(12000000)</Cpu>`
- `<SimDllArguments>-pC51</SimDllArguments>`
- `<CodeRomSize>1</CodeRomSize>`
- `<Include>..\agent\templates\chips\at89c51</Include>`

- [ ] **Step 3: Commit**

```
git add agent/templates/chips/stc89c52rc/project.uvproj.tmpl agent/templates/chips/at89c51/project.uvproj.tmpl
git commit -m "feat: add Keil project templates for STC89C52RC and AT89C51"
```

---

### Task 8: Create agent/generate.js

**Files:**
- Create: `agent/generate.js`

- [ ] **Step 1: Write generate.js**

```javascript
const { spawn } = require('child_process')
const path = require('path')
const fs = require('fs')

const ROOT_DIR = path.join(__dirname, '..')
const TEMPLATES_DIR = path.join(__dirname, 'templates', 'chips')

function buildPrompt(requirement, chip, projectDir) {
    const chipDir = path.join(TEMPLATES_DIR, chip)
    const regHPath = path.join(chipDir, 'reg.h')
    const outputPath = path.join(projectDir, 'main.c')

    return `You are an 8051 MCU C code generator. Generate a complete compilable main.c file.

Target chip: ${chip}
Register header: use #include "${regHPath}"
Output file: ${outputPath}

Chip constraints:
${getChipConstraints(chip)}

Requirement: ${requirement}

Rules:
1. Include the register header at the top: #include "${regHPath}"
2. Write a complete main() function with a while(1) loop
3. Use proper timer/GPIO initialization
4. Include delay functions if needed (use timer-based or software delay)
5. Add comments in English explaining key logic
6. Write the file to: ${outputPath}`
}

function getChipConstraints(chip) {
    const constraints = {
        'stc89c52rc': '- 8KB Flash, 512B RAM\n- 12T clock (12MHz = 1MIPS)\n- Has Timer2, AUXR, P4 port\n- Has XICON for external interrupts',
        'at89c51': '- 4KB Flash, 128B RAM\n- 12T clock\n- Standard 8051, no Timer2\n- No P4 port, no AUXR',
    }
    return constraints[chip] || constraints['stc89c52rc']
}

function generate(requirement, chip, projectDir) {
    return new Promise((resolve, reject) => {
        const prompt = buildPrompt(requirement, chip, projectDir)

        const proc = spawn('opencode', [prompt], {
            cwd: ROOT_DIR,
            stdio: ['pipe', 'pipe', 'pipe'],
            env: { ...process.env },
        })

        let stdout = ''
        let stderr = ''

        proc.stdout.on('data', (data) => {
            const text = data.toString()
            stdout += text
        })

        proc.stderr.on('data', (data) => {
            const text = data.toString()
            stderr += text
        })

        proc.on('close', (code) => {
            resolve({
                ok: code === 0,
                exitCode: code,
                output: stdout + stderr,
                mainFile: path.join(projectDir, 'main.c'),
                exists: fs.existsSync(path.join(projectDir, 'main.c')),
            })
        })

        proc.on('error', (err) => {
            reject(err)
        })
    })
}

module.exports = { generate, buildPrompt, getChipConstraints }

if (require.main === module) {
    const args = process.argv.slice(2)
    const requirement = args[0]
    const chip = args[1] || 'stc89c52rc'
    const projectDir = args[2] || path.join(ROOT_DIR, 'demo')

    if (!requirement) {
        console.error('Usage: node agent/generate.js "<requirement>" [chip] [project_dir]')
        process.exit(1)
    }

    generate(requirement, chip, projectDir).then(result => {
        console.log(JSON.stringify(result))
        process.exit(result.ok ? 0 : 1)
    }).catch(err => {
        console.error(err.message)
        process.exit(1)
    })
}
```

- [ ] **Step 2: Commit**

```
git add agent/generate.js
git commit -m "feat: add opencode orchestration for AI C code generation"
```

---

### Task 9: Add /api/ai/generate endpoint to server.js

**Files:**
- Modify: `server.js` (insert new route)
- Modify: `tests/server.test.js` (add test)

- [ ] **Step 1: Add endpoint in server.js**

Insert after `/api/burn` handler:

```javascript
    // AI generate endpoint
    if (req.url === '/api/ai/generate' && req.method === 'POST') {
        if (runningProcess) {
            res.writeHead(409, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'already running' }))
            return
        }
        let body = ''
        req.on('data', c => body += c)
        req.on('end', () => {
            let params
            try { params = JSON.parse(body) } catch {
                res.writeHead(400); res.end(JSON.stringify({error:'invalid JSON'})); return
            }
            const requirement = params.prompt
            if (!requirement) {
                res.writeHead(400); res.end(JSON.stringify({error:'prompt required'})); return
            }
            const chip = params.chip || 'stc89c52rc'
            const cfg = parseConfig()
            const projectDir = params.projectDir || cfg.projectDir

            broadcast({ type: 'status', status: 'running', text: 'AI 生成代码中...' })
            broadcast({ type: 'clear' })
            broadcast({ type: 'log', line: `[AI] 需求: ${requirement}` })
            broadcast({ type: 'log', line: `[AI] 芯片: ${chip}` })

            const genPath = path.join(SCRIPT_DIR, 'agent', 'generate.js')
            runningProcess = spawn('node', [genPath, requirement, chip, projectDir], {
                stdio: ['pipe', 'pipe', 'pipe'],
                cwd: SCRIPT_DIR,
            })

            let stdout = ''
            runningProcess.stdout.on('data', d => {
                const s = d.toString()
                stdout += s
                s.split('\n').forEach(line => {
                    if (line.trim()) broadcast({ type: 'log', line: `[AI] ${line.trim()}` })
                })
            })
            runningProcess.stderr.on('data', d => {
                d.toString().split('\n').forEach(line => {
                    if (line.trim()) broadcast({ type: 'log', line: line.trim(), level: 'warn' })
                })
            })
            runningProcess.on('close', code => {
                runningProcess = null
                const status = code === 0 ? 'success' : 'error'
                broadcast({ type: 'status', status, text: code === 0 ? '代码生成完成' : '生成失败' })
                broadcast({ type: 'done', code })
            })
            runningProcess.on('error', err => {
                runningProcess = null
                broadcast({ type: 'log', line: `[FATAL] ${err.message}`, level: 'error' })
                broadcast({ type: 'status', status: 'error', text: err.message })
            })
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: true }))
        })
        return
    }
```

- [ ] **Step 2: Add test**

Add in server.test.js after Burn Endpoint tests:

```javascript
describe('Server - AI Generate Endpoint', () => {
    it('POST /api/ai/generate returns ok with valid prompt', async () => {
        const res = await fetch('POST', '/api/ai/generate', { prompt: 'blink LED on P1_0' })
        assert.strictEqual(res.status, 200)
        assert.ok(res.body.ok)
    })

    it('POST /api/ai/generate returns 400 without prompt', async () => {
        const res = await fetch('POST', '/api/ai/generate', {})
        assert.strictEqual(res.status, 400)
    })
})
```

- [ ] **Step 3: Run server tests**

```
node --test tests/server.test.js
```

Expected: All pass (24 tests)

- [ ] **Step 4: Commit**

```
git add server.js tests/server.test.js
git commit -m "feat: add /api/ai/generate endpoint for opencode C code generation"
```

---

## Phase 4: CLI Commands

### Task 10: Create CLI scripts

**Files:**
- Create: `detect.ps1`, `burn.ps1`, `ai-gen.ps1`, `ai-build.ps1`

- [ ] **Step 1: detect.ps1**

```powershell
<#
.SYNOPSIS
    Scan USB-TTL devices and detect connected STC chip
#>
param([switch]$Full)

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
Write-Host "=== USB-TTL Devices ===" -ForegroundColor Cyan
$devices = & "$scriptDir\hwdetect.ps1" | ConvertFrom-Json
if ($devices.Count -eq 0) {
    Write-Host "  (none detected)" -ForegroundColor DarkGray
} else {
    $devices | ForEach-Object {
        Write-Host "  $($_.com)  $($_.chip)  $($_.desc)" -ForegroundColor Green
    }
}

if ($Full) {
    Write-Host ""
    Write-Host "=== Chip Detection ===" -ForegroundColor Cyan
    $result = python "$scriptDir\burn.py" detect 2>$null | ConvertFrom-Json
    if ($result.found) {
        Write-Host "  Found: $($result.chip) on $($result.com)" -ForegroundColor Green
        if ($result.magic) { Write-Host "  Magic: $($result.magic)" }
    } else {
        Write-Host "  No STC chip detected" -ForegroundColor Yellow
        if ($result.error) { Write-Host "  Error: $($result.error)" -ForegroundColor Red }
    }
}
```

- [ ] **Step 2: burn.ps1**

```powershell
<#
.SYNOPSIS
    Burn hex firmware to STC chip via USB-TTL
.PARAMETER Port
    COM port (default: auto-detect)
.PARAMETER Hex
    Path to .hex file (default: demo/out/project.hex)
#>
param([string]$Port = "auto", [string]$Hex)

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
if (-not $Hex) {
    $Hex = Join-Path $scriptDir "demo\out\project.hex"
}
if (-not (Test-Path $Hex)) {
    Write-Host "[ERROR] Hex file not found: $Hex" -ForegroundColor Red
    exit 1
}
Write-Host "Burning $Hex to $Port ..." -ForegroundColor Cyan
$result = python "$scriptDir\burn.py" flash --port $Port --hex $Hex 2>&1
Write-Host $result
```

- [ ] **Step 3: ai-gen.ps1**

```powershell
<#
.SYNOPSIS
    AI generate C code for 8051 MCU
.PARAMETER Prompt
    Natural language requirement
.PARAMETER Chip
    Target chip (stc89c52rc | at89c51)
#>
param([string]$Prompt, [string]$Chip = "stc89c52rc")

if (-not $Prompt) { Write-Host "Usage: ai-gen <prompt> [-Chip stc89c52rc|at89c51]" -ForegroundColor Yellow; exit 1 }

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
node "$scriptDir\agent\generate.js" $Prompt $Chip
```

- [ ] **Step 4: ai-build.ps1**

```powershell
<#
.SYNOPSIS
    Full AI pipeline: detect chip -> generate code -> build -> burn
.PARAMETER Prompt
    Natural language requirement
#>
param([string]$Prompt)

if (-not $Prompt) { Write-Host "Usage: ai-build <prompt>" -ForegroundColor Yellow; exit 1 }

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "=== Step 1: Detect chip ===" -ForegroundColor Cyan
$chipResult = python "$scriptDir\burn.py" detect 2>$null | ConvertFrom-Json
if (-not $chipResult.found) {
    Write-Host "[WARN] No STC chip detected, assuming stc89c52rc" -ForegroundColor Yellow
    $chip = "stc89c52rc"
} else {
    $chip = "stc89c52rc"
    Write-Host "  Found: $($chipResult.chip) on $($chipResult.com)" -ForegroundColor Green
}

Write-Host "=== Step 2: Generate code ===" -ForegroundColor Cyan
$genResult = node "$scriptDir\agent\generate.js" $Prompt $chip 2>&1 | ConvertFrom-Json
if (-not $genResult.ok) {
    Write-Host "[ERROR] Code generation failed" -ForegroundColor Red
    Write-Host $genResult.output
    exit 1
}
Write-Host "  main.c generated" -ForegroundColor Green

Write-Host "=== Step 3: Compile ===" -ForegroundColor Cyan
& "$scriptDir\build.ps1"
if ($LASTEXITCODE -ne 0) {
    Write-Host "[ERROR] Build failed (exit $LASTEXITCODE)" -ForegroundColor Red
    exit $LASTEXITCODE
}

Write-Host "=== Step 4: Burn ===" -ForegroundColor Cyan
& "$scriptDir\burn.ps1"
```

- [ ] **Step 5: Commit**

```
git add detect.ps1 burn.ps1 ai-gen.ps1 ai-build.ps1
git commit -m "feat: add CLI commands for detect, burn, ai-gen, ai-build"
```

---

## Phase 5: Dashboard UI Update

### Task 11: Update server.js HTML dashboard

**Files:**
- Modify: `server.js` (replace/render HTML with enhanced version)

- [ ] **Step 1: Add device panel + AI chat to HTML**

Replace the embedded HTML in server.js. Add three new sections:

1. Device status panel (top bar, shows USB-TTL and chip status)
2. AI chat input row (between device panel and action buttons)
3. Updated button row: [AI 生成] [▶ 编译] [▶ 烧录] [■ 停止]

The HTML update inserts these sections:

After the existing `.actions` div (lines 271-275 in current server.js), add:

```html
  <div class="ai-bar">
    <input id="aiPrompt" placeholder="描述你的需求，例如: 让P1.0的LED以500ms闪烁" style="flex:1" />
    <select id="aiChip">
      <option value="stc89c52rc">STC89C52RC</option>
      <option value="at89c51">AT89C51</option>
    </select>
    <button class="btn build" onclick="startAI()">AI 生成</button>
  </div>
```

And add CSS:

```css
.ai-bar{display:flex;gap:10px;margin-bottom:16px}
.ai-bar input{flex:1;min-width:250px;padding:8px 12px;border:1px solid #30363d;border-radius:6px;background:#0d1117;color:#c9d1d9;font-size:14px}
.ai-bar input:focus{outline:none;border-color:#58a6ff}
.ai-bar select{padding:8px 12px;border:1px solid #30363d;border-radius:6px;background:#0d1117;color:#c9d1d9;font-size:14px}
```

Add device status bar CSS + HTML after header:

```css
.device-bar{display:flex;gap:16px;margin-bottom:16px;font-size:12px;color:#8b949e}
.device-bar .ok{color:#3fb950}
.device-bar .err{color:#f85149}
```

Add HTML after `.header`:

```html
  <div class="device-bar" id="deviceBar">
    <span>USB: <span id="usbStatus">检测中...</span></span>
    <span>芯片: <span id="chipStatus">-</span></span>
  </div>
```

Add JavaScript functions:

```javascript
let currentChip = 'stc89c52rc'

function updateDevices() {
  fetch('/api/devices').then(r => r.json()).then(devices => {
    const el = document.getElementById('usbStatus')
    if (devices.length > 0) {
      const d = devices[0]
      el.innerHTML = `<span class="ok">${d.chip} @ ${d.com}</span>`
    } else {
      el.innerHTML = '<span class="err">未检测到</span>'
    }
  }).catch(() => {})
}

function detectChip() {
  fetch('/api/detect', { method: 'POST' }).then(r => r.json()).then(data => {
    const el = document.getElementById('chipStatus')
    if (data.found) {
      el.innerHTML = `<span class="ok">${data.chip}</span>`
      currentChip = data.chip.startsWith('STC') ? 'stc89c52rc' : 'at89c51'
      document.getElementById('aiChip').value = currentChip
    } else {
      el.innerHTML = '<span class="err">未检测到</span>'
    }
  }).catch(() => {})
}

function startAI() {
  const prompt = document.getElementById('aiPrompt').value.trim()
  if (!prompt) { alert('请输入需求描述'); return }
  const chip = document.getElementById('aiChip').value
  fetch('/api/ai/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, chip })
  }).then(r => r.json()).then(d => {
    if (d.ok) setButtons(true)
  }).catch(e => alert('连接失败: ' + e.message))
}

// Poll devices every 3s, detect chip once on load
updateDevices()
setInterval(updateDevices, 3000)
detectChip()
```

Update SSE `onmessage` handler to handle `chip_detect`:

```javascript
case 'chip_detect':
  if (msg.data && msg.data.found) {
    document.getElementById('chipStatus').innerHTML = `<span class="ok">${msg.data.chip}</span>`
  }
  break
```

- [ ] **Step 2: Run existing tests to verify no regressions**

```
node --test tests/server.test.js
Invoke-Pester tests/
```

Expected: All existing tests still pass

- [ ] **Step 3: Commit**

```
git add server.js
git commit -m "feat: add device panel and AI chat to dashboard UI"
```

---

## Phase 6: Integration & Final Tests

### Task 12: Integration test for full pipeline

**Files:**
- Modify: `tests/server.test.js` (add pipeline orchestration test)

- [ ] **Step 1: Add integration test**

```javascript
describe('Server - Integration', () => {
    it('full pipeline: /api/devices -> /api/detect -> /api/ai/generate', async () => {
        const devices = await fetch('GET', '/api/devices')
        assert.strictEqual(devices.status, 200)
        assert.ok(Array.isArray(JSON.parse(devices.body)))

        const detect = await fetch('POST', '/api/detect')
        assert.strictEqual(detect.status, 200)
        const chipData = JSON.parse(detect.body)
        assert.ok('found' in chipData)

        const gen = await fetch('POST', '/api/ai/generate', { prompt: 'blink LED on P1_0', chip: 'stc89c52rc' })
        assert.strictEqual(gen.status, 200)
        assert.ok(gen.body.ok)
    })

    it('server serves dashboard HTML with new elements', async () => {
        const res = await fetch('GET', '/')
        assert.strictEqual(res.status, 200)
        assert.ok(res.body.includes('aiPrompt'))
        assert.ok(res.body.includes('deviceBar'))
    })
})
```

- [ ] **Step 2: Run full test suite**

```
node --test tests/server.test.js
Invoke-Pester tests/
```

- [ ] **Step 3: Commit**

```
git add tests/server.test.js
git commit -m "test: add integration test for full pipeline"
```

---

### Task 13: Final verification checklist

- [ ] Run `node --test tests/server.test.js` — all 26 tests pass
- [ ] Run `Invoke-Pester tests/` — all 44 tests pass
- [ ] Start server: `node server.js` — no errors on startup
- [ ] Open `http://localhost:3457` — dashboard loads with device panel
- [ ] AI chat input, chip selector visibly present
- [ ] All five buttons present: [AI 生成] [编译] [烧录] [停止]
- [ ] `.\detect.ps1` runs without error
- [ ] `.\detect.ps1 -Full` runs without error
- [ ] `.\ai-gen.ps1 "test"` accepts argument
