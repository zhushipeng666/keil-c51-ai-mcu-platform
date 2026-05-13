# Keil C51 AI MCU Platform - Design Spec

**Date**: 2026-05-12
**Status**: Draft

---

## 1. Overview

Upgrade the existing Keil C51 build automation tool into a full AI-driven MCU development platform for 8051-compatible microcontrollers. The platform adds hardware detection (USB-TTL, chip identification), STC-ISP flash programming, and AI-powered C code generation via opencode.

**Target chips**: STC89/90 series (STC89C52RC, etc.), AT89C51 series

**Hardware**: USB-TTL modules (CH340, CH341, PL2303, CP2102, FT232), USBasp for AT89C51 ISP

---

## 2. Architecture

```
Web Dashboard (embedded HTML in server.js)
  |-- Device Status Panel (USB/COM/chip)
  |-- AI Chat Input Box
  |-- Build / Burn Buttons (independent)
  |-- Terminal (SSE)

server.js (Node.js HTTP + SSE)
  |-- GET  /api/devices     → hwdetect.ps1
  |-- POST /api/detect      → burn.py detect
  |-- POST /api/burn        → burn.py flash
  |-- POST /api/ai/generate → agent/generate.js → opencode CLI
  |-- Existing: /api/build, /api/flash, /api/config

Engine Layer:
  hwdetect.ps1         WMI USB-TTL adapter scan
  burn.py              stcgal wrapper (detect / flash / info)
  agent/generate.js    opencode prompt orchestration
  agent/templates/     reg.h + .uvproj templates per chip

  Existing:
    build.ps1          UV4.exe build wrapper
    stream_build.ps1   UV4.exe build with stdout streaming
```

---

## 3. Modules

### 3.1 Hardware Detection (`hwdetect.ps1`)

- Pure PowerShell, no external dependencies
- WMI query `Win32_PnPEntity` filtered by hardware ID patterns
- Matches: CH340, CH341, PL2303, CP210x, FT232, USB-SERIAL
- Output: JSON array `[{port, chip, description, vid, pid}]`
- Invoked by server.js via `spawn('powershell', ...)`
- Frontend polls `/api/devices` every 3 seconds

### 3.2 Chip Detection & Burning (`burn.py`)

- Python 3 script wrapping stcgal
- Commands:
  - `python burn.py detect --port auto` → try each COM, return chip model JSON
  - `python burn.py flash --port COM3 -f firmware.hex` → burn hex to chip
  - `python burn.py info --port COM3` → read chip info
- Chip auto-detection: iterate com ports from hwdetect, call stcgal with 5s timeout per port
- STC89/90: use stcgal protocol auto
- AT89C51: fallback to USBasp + avrdude if stcgal fails
- Output example: `{"com":"COM3","chip":"STC89C52RC","flash_size":"8K"}`

### 3.3 AI Code Generation (`agent/`)

Directory structure:
```
agent/
  templates/
    chips/
      stc89c52rc/
        reg.h               STC89C52RC full SFR definitions
        project.uvproj.tmpl  Keil project (STC device, 12T clock)
      at89c51/
        reg.h               AT89C51 standard 8051 SFR definitions
        project.uvproj.tmpl  Keil project (Atmel, standard 8051)
  generate.js                opencode invocation orchestrator
```

Flow:
1. User submits prompt via Web or CLI
2. server.js → `POST /api/ai/generate {prompt, chip}`
3. `generate.js` constructs opencode prompt:
   - Requirement text
   - `Use #include "{chip}/reg.h" for register definitions`
   - `Write main.c to {projectDir}/main.c`
   - `Update {projectDir}/project.uvproj if needed`
4. opencode spawned as child process
5. SSE pushes opencode stdout progress to frontend
6. On complete: frontend enables Build button

### 3.4 Sever API Extensions

| Endpoint | Method | Input | Output | Notes |
|----------|--------|-------|--------|-------|
| `/api/devices` | GET | - | `[{port, chip, description}]` | New |
| `/api/detect` | POST | `{port?}` | `{chip, flash_size, protocol}` | New |
| `/api/burn` | POST | `{port, hex?}` | SSE stream | New |
| `/api/ai/generate` | POST | `{prompt, chip}` | SSE stream | New |
| `/api/build` | POST | - | SSE stream | Existing |
| `/api/flash` | POST | - | SSE stream | Existing (UV4 -f) |
| `/api/cancel` | POST | - | `{ok}` | Existing |
| `/api/config` | GET/POST | varies | config object | Existing |

All new endpoints push progress via `broadcast()` SSE.

### 3.5 CLI Commands

```powershell
# Full auto pipeline: detect → generate → build → burn
ai-build "让P1.0的LED以500ms闪烁"

# Code generation only
ai-gen "让P1.0的LED以500ms闪烁" --chip stc89c52rc

# Hardware scan
detect.ps1

# Direct USB-TTL burn
burn.ps1 -Port COM3 -Hex firmware.hex
```

### 3.6 Existing Modules (Unchanged)

- `build.ps1` — UV4 build with license retry, error code mapping
- `stream_build.ps1` — UV4 real-time output streaming
- `flash.ps1` / `flash.cmd` — wrap build.ps1 -Flash
- `start.cmd` — launch Web server
- `config.psd1` — project configuration
- Tests — maintained and extended for new modules

---

## 4. Dependencies

| Dependency | Purpose | Installation |
|-----------|---------|--------------|
| Node.js (existing) | HTTP server, SSE | - |
| UV4.exe (existing) | Keil C51 compiler | Keil C51 IDE |
| Python 3 | stcgal runtime | `pip install stcgal pyserial` |
| opencode | AI code generation | npm global or PATH |
| avrdude | AT89C51 ISP programming | `winget install avrdude` |

---

## 5. Error Handling

| Scenario | Response |
|----------|----------|
| No USB-TTL detected | `{devices:[]}`, UI shows "未检测到设备" |
| Chip not responding | `{found:false, error:"timeout"}`, retry button in UI |
| Burn fails (wrong chip) | SSE error, suggest re-detect |
| opencode not found | `/api/ai/generate` returns 500, "opencode 未安装" |
| Build fails | SSE error stream, exit code in status |
| Concurrent operations | 409 Conflict, "已有任务在运行中" |
| License locked | Auto-retry per existing build.ps1 logic |

---

## 6. File Tree

```
keil_c51_build/
  hwdetect.ps1           [NEW] USB-TTL hardware scanner
  burn.py                [NEW] stcgal wrapper
  burn.ps1               [NEW] CLI helper for burn.py
  detect.ps1             [NEW] CLI helper for hardware + chip scan
  ai-build.ps1           [NEW] CLI full auto pipeline
  ai-gen.ps1             [NEW] CLI code generation only
  agent/
    generate.js          [NEW] opencode orchestrator
    templates/
      chips/
        stc89c52rc/
          reg.h          [NEW] STC89C52RC register definitions
          project.uvproj.tmpl [NEW]
        at89c51/
          reg.h          [NEW] AT89C51 register definitions
          project.uvproj.tmpl [NEW]
  server.js              [MOD] Add 4 new API endpoints, extend HTML
  config.psd1            [MOD] Add burn config (default port, avrdude path)
  build.ps1              [KEEP] Unchanged
  stream_build.ps1       [KEEP] Unchanged
  flash.ps1              [KEEP] Unchanged
```

---

## 7. Verification

- `Invoke-Pester tests\` for all PowerShell modules
- `node --test tests\server.test.js` for all HTTP endpoints
- Manual verification checklist:
  - [ ] Plug USB-TTL → Dashboard shows device on COMx
  - [ ] Connect STC89C52RC → Detect shows chip model
  - [ ] AI generate "LED blink" → produces compilable main.c
  - [ ] Build → Keil compiles without errors
  - [ ] Burn → hex flashes to physical chip
  - [ ] LED blinks on target board
  - [ ] CLI `ai-build` produces same result end-to-end
