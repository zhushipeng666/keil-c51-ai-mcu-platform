# Keil C51 AI Platform Optimization Design

**Date**: 2026-05-12
**Status**: Approved direction, pending implementation plan

## 1. Goal

Upgrade `keil_c51_build` from a Keil C51 build/flash helper into a complete AI-assisted 8051/STC MCU development workbench.

The platform should keep the current Keil C51 build capability, then add hardware detection, STC chip identification, STC burning, AI code generation, AI build-error repair, and an end-to-end web workflow.

The desired end state is:

- User describes a target behavior in natural language.
- AI generates or modifies the C51 project.
- The system compiles with Keil C51.
- If compilation fails, AI reads the log and repairs the project.
- The system detects the USB-TTL adapter and chip.
- The system burns the generated firmware.
- The web dashboard shows each step and its logs in real time.

## 2. Recommended Route

Use the complete platform route rather than only stabilizing the existing scripts.

Rejected route A: only harden the current build scripts. This is low risk but does not satisfy the goal of a complete AI MCU workbench.

Rejected route B: add only hardware detection and simple AI generation. This gives partial value but leaves build repair, project explanation, and one-click pipeline work unfinished.

Selected route C: platformize the current tool in phases. This keeps the existing working Keil build path, then adds modular services for config, logs, devices, burning, AI generation, AI repair, and pipeline execution.

## 3. Target Architecture

```text
keil_c51_build/
  server.js                  HTTP server entry point
  config.psd1                Shared project and tool configuration
  package.json               Node scripts and tests

  lib/
    config.js                Read, validate, and update config.psd1
    sse.js                   Server-Sent Events clients and broadcasting
    process-runner.js        Start, stream, cancel, and kill process trees
    build-runner.js          Keil C51 build and Keil flash orchestration
    device-service.js        USB-TTL and COM-port detection wrapper
    burn-service.js          STC chip detect and burn orchestration
    ai-service.js            AI command invocation and event streaming
    project-service.js       Keil project inspection and project file helpers
    task-pipeline.js         End-to-end generate, build, repair, burn flow

  scripts/
    build.ps1                Existing Keil build wrapper
    stream_build.ps1         Existing stream-oriented build wrapper
    flash.ps1                Existing Keil flash wrapper
    hwdetect.ps1             New USB-TTL hardware scanner
    burn.ps1                 New PowerShell wrapper for STC burning
    ai-build.ps1             New one-click AI pipeline CLI helper

  tools/
    burn.py                  stcgal wrapper for chip detect and burn
    inspect_uvproj.ps1       Keil project file inspection helper
    check_env.ps1            Environment diagnostics helper

  agent/
    generate.js              AI code generation orchestration
    repair.js                AI build-error repair orchestration
    explain.js               AI project explanation orchestration
    templates/
      chips/
        stc89c52rc/
          reg.h
          project.uvproj.tmpl
          examples/
        at89c51/
          reg.h
          project.uvproj.tmpl
          examples/

  public/
    index.html               Browser UI
    app.js                   Browser behavior and API calls
    style.css                Dashboard styling

  logs/                      Build, AI, device, and burn logs
  snapshots/                 Pre-AI-change project snapshots
  tests/                     PowerShell, Node, and Python tests
```

## 4. Configuration Design

Keep `config.psd1` as the shared source for PowerShell scripts while adding a Node configuration service that reads, validates, and updates it safely.

Target fields:

```powershell
@{
    UV4Path = "D:\Keil5_C51\UV4\UV4.exe"
    ProjectPath = "E:\keil_c51_build\demo"
    ProjectFile = "project.uvproj"

    OutputDir = "out"
    LogDir = "logs"
    SnapshotDir = "snapshots"

    LicenseRetryMax = 10
    LicenseRetryWait = 60

    DefaultChip = "stc89c52rc"
    DefaultPort = "auto"
    BurnTool = "stcgal"
    PythonPath = "python"
    OpenCodePath = "opencode"

    AiMode = "open"
    AiAllowProjectWrite = $true
    AiAllowToolEdit = $true
    AiMaxRepairRounds = 3
}
```

`lib/config.js` exposes:

```text
readConfig()
writeConfig(patch)
validateConfig(config)
getProjectFullPath(config)
getLogDir(config)
getSnapshotDir(config)
```

The first implementation can keep regex-based updates if it is centralized in `lib/config.js`. Later, if config grows too much, a JSON config mirror can be added, but it is not required for the first platform pass.

## 5. Environment Diagnostics

Add an environment check endpoint so users can see missing tools before starting a workflow.

Endpoint:

```text
GET /api/env
```

Checks:

- Node.js runtime is active.
- PowerShell is available.
- `UV4.exe` exists.
- Default `.uvproj` exists.
- Python is available.
- `stcgal` is available.
- `opencode` is available.
- Project directory is writable.
- Log and snapshot directories are writable.

Response example:

```json
{
  "node": true,
  "powershell": true,
  "uv4": true,
  "project": true,
  "python": true,
  "stcgal": false,
  "opencode": true,
  "warnings": ["stcgal is not installed; STC burning is unavailable"]
}
```

## 6. Build System

Keep the current `build.ps1` and `stream_build.ps1` behavior, but make build execution a first-class service.

Changes:

- Route all build operations through `lib/build-runner.js`.
- Store logs under `logs/` instead of scattering them in project directories.
- Emit structured result events in addition to plain text log lines.
- Preserve Keil exit-code semantics: `0` success, `1` warning, `2+` failure.
- Keep license retry behavior in `build.ps1`.
- Improve cancellation by killing the full Windows process tree with `taskkill /PID <pid> /T /F`.

Endpoints:

```text
POST /api/build
POST /api/build/clean
POST /api/flash-keil
POST /api/cancel
GET  /api/build/status
```

Structured build result:

```json
{
  "taskId": "20260512-153000",
  "type": "build",
  "exitCode": 2,
  "status": "failed",
  "warnings": 1,
  "errors": 3,
  "logFile": "logs/20260512-153000-build.log",
  "durationMs": 5210
}
```

## 7. Log System

All major operations write logs and JSON summaries.

Log layout:

```text
logs/
  20260512-153000-build.log
  20260512-153000-build.json
  20260512-153400-ai-generate.log
  20260512-153500-ai-repair.log
  20260512-153800-burn.log
```

Endpoints:

```text
GET /api/logs
GET /api/logs/latest
GET /api/logs/:id
```

The dashboard uses SSE for live logs and the log endpoints for history.

## 8. Device Detection

Add `scripts/hwdetect.ps1` to scan USB-TTL adapters and COM ports.

Detected adapters:

- CH340
- CH341
- CP2102 and CP210x
- PL2303
- FT232
- Generic USB-SERIAL adapters

Output:

```json
[
  {
    "port": "COM3",
    "adapter": "CH340",
    "description": "USB-SERIAL CH340",
    "vid": "1A86",
    "pid": "7523"
  }
]
```

Endpoint:

```text
GET /api/devices
```

`lib/device-service.js` owns command invocation and output normalization.

## 9. Chip Detection

Use Python and `stcgal` for STC chip detection.

CLI:

```text
python tools/burn.py detect --port auto
python tools/burn.py detect --port COM3
```

Endpoint:

```text
POST /api/chip/detect
```

Response:

```json
{
  "found": true,
  "port": "COM3",
  "chip": "STC89C52RC",
  "flashSize": "8K",
  "protocol": "stc89"
}
```

The UI must show a reset/power-cycle prompt because STC ISP detection often requires the chip to reset into bootloader mode.

## 10. Burning System

Separate Keil flash from STC burning.

Keil flash stays available as:

```text
POST /api/flash-keil
```

STC burning is added as:

```text
POST /api/burn
```

Burn flow:

```text
validate hex file
detect or use selected COM port
prompt user to reset or power-cycle the chip
run stcgal through tools/burn.py
stream burn logs through SSE
write burn log and JSON result
```

Command shape:

```text
python tools/burn.py flash --port COM3 --hex demo/out/project.hex
```

## 11. AI Permissions

The platform intentionally gives AI broad project-level ability because the user wants fewer restrictions.

Modes:

```text
strict       AI can modify only main.c
project     AI can modify files inside the active Keil project directory
open        AI can modify the project directory and this tool's own code
```

Recommended default:

```text
AiMode = "open"
```

Allowed in open mode:

- Read the whole `keil_c51_build` project.
- Modify active Keil project files.
- Add `.c` and `.h` files.
- Modify `.uvproj` files.
- Add examples and templates.
- Modify AI orchestration scripts.
- Modify dashboard code.
- Run builds and inspect logs.
- Repair build failures across multiple rounds.

Minimum safety boundaries:

- Do not delete the whole project directory.
- Do not write to `C:\Windows`, `Program Files`, or other system directories.
- Do not silently modify the Keil installation directory.
- Do not silently change global environment variables.
- Create a snapshot before AI modifies files.
- Record a diff summary after AI modifies files.

This gives AI enough freedom to build and repair real projects while keeping damage limited to recoverable project changes.

## 12. AI Code Generation

Add `agent/generate.js` and endpoint:

```text
POST /api/ai/generate
```

Request:

```json
{
  "prompt": "Make the LED on P1.0 blink every 500ms",
  "chip": "stc89c52rc",
  "projectPath": "E:\\keil_c51_build\\demo",
  "mode": "open"
}
```

Generation prompt structure:

```text
You are a Keil C51 and 8051 MCU development assistant.

Target chip: STC89C52RC
Compiler: Keil C51
Project directory: E:\keil_c51_build\demo

User requirement:
Make the LED on P1.0 blink every 500ms.

Rules:
Use Keil C51 compatible C.
Avoid C99/C11 features unsupported by C51.
You may modify necessary project files.
You may add .c and .h files.
You may update project.uvproj if needed.
Summarize changed files after completion.
If hardware wiring is unclear, state the default assumption.
```

## 13. AI Build Repair

Add `agent/repair.js` and endpoint:

```text
POST /api/ai/repair
```

Repair flow:

```text
build fails
collect latest build log
AI analyzes Keil C51 errors
AI edits relevant files
save diff summary
run build again
repeat up to AiMaxRepairRounds
```

Common repair targets:

- Missing header files.
- Wrong register names.
- Unsupported C99 syntax.
- Invalid `sbit` declarations.
- Invalid interrupt function declarations.
- Missing source file entries in `.uvproj`.
- Wrong chip template.
- Bad include paths.

## 14. AI Project Explanation

Add `agent/explain.js` and endpoint:

```text
POST /api/ai/explain
```

The explanation mode should summarize:

- Current project structure.
- Current chip assumptions.
- Main firmware behavior.
- Used ports and pins.
- Interrupts and timers.
- Build output and generated hex path.
- Suggested next experiments.

## 15. One-Click AI Pipeline

Add `lib/task-pipeline.js` and endpoint:

```text
POST /api/ai/pipeline
```

Pipeline:

```text
check environment
scan USB-TTL devices
detect chip if requested
generate or modify code with AI
build with Keil C51
repair with AI if build fails
rebuild
locate hex output
burn with stcgal if requested
return final result
```

Request:

```json
{
  "prompt": "Make P1.0 blink every 500ms, compile, and burn it",
  "chip": "auto",
  "port": "auto",
  "autoRepair": true,
  "autoBurn": true
}
```

## 16. Web Dashboard

Move the embedded HTML out of `server.js` into `public/`.

UI sections:

- Top status bar: Keil status, device status, chip status, AI status.
- Project panel: project path, project file, chip, COM port, hex path.
- AI panel: prompt input, generate button, repair button, explain button, one-click pipeline button.
- Device panel: USB-TTL list, chip detect, reset prompt, burn button.
- Terminal panel: live SSE logs and task status.

Primary buttons:

```text
Check Environment
Detect Devices
Detect Chip
AI Generate Code
Build
AI Repair
Burn
One-Click Run
Cancel Task
```

## 17. Task State Model

Represent all operations as jobs.

Job states:

```text
idle
queued
running
waiting-user-reset
success
warning
failed
cancelled
```

Job types:

```text
env-check
device-scan
chip-detect
ai-generate
build
ai-repair
burn
pipeline
```

SSE event shape:

```json
{
  "type": "job",
  "jobId": "20260512-001",
  "stage": "build",
  "status": "running",
  "message": "Compiling main.c"
}
```

## 18. Error Handling

Every user-facing failure should include the error, likely cause, suggested action, log path, and whether AI repair can help.

Error classes:

- `CONFIG_ERROR`
- `UV4_NOT_FOUND`
- `PROJECT_NOT_FOUND`
- `BUILD_FAILED`
- `LICENSE_BUSY`
- `NO_DEVICE`
- `CHIP_TIMEOUT`
- `BURN_FAILED`
- `AI_TOOL_NOT_FOUND`
- `AI_REPAIR_EXHAUSTED`
- `TASK_CANCELLED`

Example:

```json
{
  "error": "BUILD_FAILED",
  "message": "Keil C51 build failed",
  "suggestion": "Click AI Repair to analyze the latest build log and modify the project",
  "canAiRepair": true,
  "logFile": "logs/20260512-153000-build.log"
}
```

## 19. Templates

Create chip templates so AI does not invent register definitions.

Template layout:

```text
agent/templates/chips/stc89c52rc/
  reg.h
  project.uvproj.tmpl
  examples/
    led_blink.c
    timer0_blink.c
    uart_echo.c
    button_led.c

agent/templates/chips/at89c51/
  reg.h
  project.uvproj.tmpl
  examples/
    led_blink.c
    timer0_blink.c
    uart_echo.c
```

Template variables:

```text
{{PROJECT_NAME}}
{{CHIP_NAME}}
{{CLOCK_HZ}}
{{MAIN_C}}
{{OUTPUT_DIR}}
```

## 20. Implementation Phases

Phase 1: stabilize and modularize current tool.

- Add `README.md`.
- Add `package.json`.
- Move dashboard files into `public/`.
- Add `lib/config.js`.
- Add `lib/sse.js`.
- Add `lib/process-runner.js`.
- Add `lib/build-runner.js`.
- Improve cancel behavior with Windows process-tree kill.
- Add `/api/env`.
- Add Node tests for config and server endpoints.

Phase 2: add hardware detection and burning.

- Add `scripts/hwdetect.ps1`.
- Add `GET /api/devices`.
- Add `tools/burn.py`.
- Add `POST /api/chip/detect`.
- Add `POST /api/burn`.
- Add device and burn panels to the UI.
- Add hardware and burn tests where feasible.

Phase 3: add AI generation.

- Add `agent/generate.js`.
- Add chip templates.
- Add `POST /api/ai/generate`.
- Add snapshot creation before AI writes files.
- Add diff summary after AI writes files.
- Add AI prompt panel to the UI.

Phase 4: add AI repair.

- Add `agent/repair.js`.
- Add `POST /api/ai/repair`.
- Collect latest build logs automatically.
- Retry build up to `AiMaxRepairRounds`.
- Show repair attempts and changed files in the UI.

Phase 5: add one-click pipeline.

- Add `lib/task-pipeline.js`.
- Add `POST /api/ai/pipeline`.
- Connect environment check, device detection, chip detection, AI generation, build, repair, and burn.
- Add one-click pipeline UI.
- Add end-to-end manual verification checklist.

## 21. Testing Strategy

PowerShell tests:

```text
tests/config.tests.ps1
tests/build_functions.tests.ps1
tests/stream_build.tests.ps1
tests/hwdetect.tests.ps1
```

Node tests:

```text
tests/server.test.js
tests/config.test.js
tests/build-runner.test.js
tests/ai-service.test.js
```

Python tests:

```text
tests/burn.tests.py
```

Manual verification:

```text
start dashboard
check environment
build demo project
plug USB-TTL adapter
verify COM port appears
connect STC89C52RC
detect chip
generate LED blink code with AI
compile generated code
repair with AI if compilation fails
burn generated hex
confirm target board behavior
```

## 22. Acceptance Criteria

The optimization is complete when:

- The dashboard starts from `start.cmd` and serves the UI from `public/`.
- `/api/env` reports useful diagnostics.
- Existing build and Keil flash behavior still works.
- Build cancellation kills the full child process tree on Windows.
- Build logs and JSON summaries are written under `logs/`.
- USB-TTL devices are listed by `/api/devices`.
- STC chip detection works through `tools/burn.py` and `/api/chip/detect`.
- STC burning works through `/api/burn`.
- AI can generate Keil C51 code for at least LED blink.
- AI can repair at least one real or simulated Keil C51 build failure.
- The one-click pipeline can generate, build, repair if needed, and burn.
- Tests cover the modular services that do not require physical hardware.

## 23. Non-Goals For The First Implementation

- Do not replace Keil C51 with another compiler.
- Do not build a cloud service.
- Do not require user login.
- Do not support every 8051 derivative immediately.
- Do not fully automate physical reset timing for every STC board variant.
- Do not remove the existing `build.ps1`, `stream_build.ps1`, or `.cmd` entry points.

## 24. Review Notes

This design intentionally gives AI broad project write access in `open` mode. The safety model relies on snapshots, diff summaries, and blocking obvious system-directory writes rather than tightly restricting AI to one file.

This design is scoped for one project and can be implemented in phases without breaking the existing build workflow.
