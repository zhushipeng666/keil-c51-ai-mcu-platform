# Keil C51 AI MCU Platform

Keil C51 AI MCU Platform is a Windows-first dashboard for 8051/STC development. It wraps Keil uVision `UV4.exe`, streams build logs to a browser UI, detects USB-TTL adapters, calls `stcgal` for STC serial burning, and uses OpenCode to generate or repair C51 source code.

## Features

- Keil C51 build wrapper with streamed output
- Web dashboard at `http://localhost:3457`
- USB-TTL scan for CH340, CP210x, PL2303, FTDI and similar adapters
- STC chip detect and serial burn through `tools/burn.py`
- AI code generation with project snapshots and diff reporting
- AI build repair and one-click build/repair pipeline
- Test coverage for PowerShell and Node.js modules

## Requirements

- Windows PowerShell 5.1 or newer
- Node.js 18 or newer
- Keil C51/uVision with `UV4.exe`
- Python 3 for STC burning
- `stcgal` and `pyserial` for STC serial burn
- OpenCode CLI for AI generation/repair

Install STC burn dependencies if needed:

```powershell
pip install stcgal pyserial
```

## Quick Start

Run:

```cmd
start.cmd
```

The script starts `server.js` and opens the browser automatically.

Manual start:

```powershell
node server.js
```

Open:

```text
http://localhost:3457
```

## Common Commands

```powershell
npm test
Invoke-Pester tests\
powershell -ExecutionPolicy Bypass -File .\build.ps1
powershell -ExecutionPolicy Bypass -File .\stream_build.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\burn.ps1 -Port COM3 -Hex .\demo\out\project.hex
```

Optional cleanup preview:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\clean.ps1 -BuildOutputs
```

Actually remove generated build outputs only after reviewing the dry-run output:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\clean.ps1 -BuildOutputs -Apply
```

## Project Layout

```text
agent/      AI generation, repair, and pipeline helpers
demo/       Minimal Keil 8051 project and generated build outputs
docs/       Platform design docs and plans
lib/        Server modules for config, SSE, process, and build logic
public/     Browser dashboard files
scripts/    CLI helper scripts
tests/      Node.js and Pester tests
tools/      Python tooling, including STC burn wrapper
```

## Flashing Notes

`Keil Flash 命令` runs UV4 with `-f`. UV4 exit code `0` only means the Keil Flash command completed; it does not prove hardware was connected or MCU flash was verified.

For STC chips, use the real serial burn flow:

1. Connect a USB-TTL adapter.
2. Click `扫描设备`.
3. Select the COM port.
4. Optionally click `检测芯片`.
5. Click `STC 烧录`.

## Configuration

Edit `config.psd1` for local paths and defaults:

- `UV4Path`
- `ProjectPath`
- `ProjectFile`
- `DefaultChip`
- `DefaultPort`
- `PythonPath`
- `OpenCodePath`
- `AiMode`

## Tests

Run all JavaScript tests:

```powershell
npm test
```

Run PowerShell tests:

```powershell
Invoke-Pester tests\
```
