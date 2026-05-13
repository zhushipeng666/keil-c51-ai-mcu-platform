const http = require('http')
const fs = require('fs')
const path = require('path')

const { readConfig, writeConfig } = require('./lib/config')
const { addClient, removeClient, broadcast, sendSSE } = require('./lib/sse')
const { runPowerShell, runPython, killProcessTree, runOpenCode, formatDuration } = require('./lib/process-runner')
const { createBuildTask, parseBuildOutput, getBuildStatus, getHexPath, getKeilFlashNotice } = require('./lib/build-runner')
const { snapshotProject, computeDiff, createGenerateTask } = require('./agent/generate')

const PORT = process.env.PORT || 3457
const SCRIPT_DIR = __dirname
const CONFIG_PATH = process.env.CONFIG_PATH || path.join(SCRIPT_DIR, 'config.psd1')
const PUBLIC_DIR = path.join(SCRIPT_DIR, 'public')

let runningProcess = null
let runningMode = null

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.json': 'application/json',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
}

function json(res, code, data) {
    res.writeHead(code, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(data))
}

function serveStatic(req, res) {
    let urlPath = req.url === '/' ? '/index.html' : req.url
    if (urlPath.startsWith('/public/')) {
        urlPath = urlPath.replace('/public/', '/')
    }
    const filePath = path.join(PUBLIC_DIR, urlPath)
    if (!filePath.startsWith(PUBLIC_DIR)) {
        res.writeHead(403)
        res.end('Forbidden')
        return
    }
    const ext = path.extname(filePath).toLowerCase()
    const contentType = MIME[ext] || 'application/octet-stream'
    fs.readFile(filePath, (err, data) => {
        if (err) {
            if (err.code === 'ENOENT') {
                res.writeHead(404)
                res.end('Not Found')
            } else {
                res.writeHead(500)
                res.end('Internal Server Error')
            }
        } else {
            res.writeHead(200, { 'Content-Type': contentType })
            res.end(data)
        }
    })
}

function checkEnvironment() {
    const cfg = readConfig(CONFIG_PATH)
    const result = {
        node: true,
        powershell: false,
        uv4: false,
        project: false,
        python: false,
        stcgal: false,
        opencode: false,
        warnings: [],
    }

    try {
        const { execSync } = require('child_process')
        execSync('powershell.exe -Command "Write-Host ok"', { timeout: 5000, stdio: 'pipe' })
        result.powershell = true
    } catch { result.powershell = false }

    result.uv4 = cfg.uv4 ? fs.existsSync(cfg.uv4) : false
    result.project = cfg.projectFull ? fs.existsSync(cfg.projectFull) : false

    try {
        const { execSync } = require('child_process')
        execSync('python --version', { timeout: 5000, stdio: 'pipe' })
        result.python = true
    } catch { result.python = false }

    if (result.python) {
        try {
            const { execSync } = require('child_process')
            execSync('python -c "import stcgal"', { timeout: 5000, stdio: 'pipe' })
            result.stcgal = true
        } catch {
            result.stcgal = false
            result.warnings.push('stcgal 未安装; STC 烧录不可用。运行: pip install stcgal pyserial')
        }
    } else {
        result.warnings.push('Python 未安装或不在 PATH 中')
    }

    try {
        const { execSync } = require('child_process')
        execSync('opencode --version', { timeout: 5000, stdio: 'pipe' })
        result.opencode = true
    } catch {
        result.opencode = false
        result.warnings.push('opencode 未安装; AI 生成功能不可用')
    }

    if (!result.uv4) result.warnings.push('UV4.exe 未找到; 编译功能不可用')
    if (!result.project) result.warnings.push('默认项目文件未找到')

    return result
}

function scanDevices() {
    const hwdetectPath = path.join(SCRIPT_DIR, 'hwdetect.ps1')
    if (!fs.existsSync(hwdetectPath)) return []
    try {
        const { execSync } = require('child_process')
        const output = execSync(
            `powershell.exe -ExecutionPolicy Bypass -File "${hwdetectPath}"`,
            { timeout: 10000, stdio: 'pipe' }
        ).toString()
        return JSON.parse(output)
    } catch { return [] }
}

function runTask(req, res, mode) {
    if (runningProcess) {
        return json(res, 409, { error: '已有任务在运行中' })
    }

    const cfg = readConfig(CONFIG_PATH)
    const { scriptPath, args, projectFull } = createBuildTask(cfg, mode)

    broadcast({ type: 'status', status: 'running', text: mode === 'flash-keil' ? 'Keil 烧录中...' : '编译中...' })
    broadcast({ type: 'clear' })
    broadcast({ type: 'log', line: `[INFO] 启动 ${mode === 'flash-keil' ? 'Keil 烧录' : '编译'}...` })
    broadcast({ type: 'log', line: `[INFO] 项目: ${projectFull}` })

    const startTime = Date.now()
    let taskExitCode = null

    const { proc } = runPowerShell(scriptPath, args, {
        cwd: SCRIPT_DIR,
        onStdout: (data) => {
            const lines = data.split('\n')
            for (const line of lines) {
                const parsed = parseBuildOutput(line)
                if (!parsed) continue
                if (parsed.exitCode !== null) {
                    taskExitCode = parsed.exitCode
                }
                broadcast({ type: 'log', line: parsed.trimmed, level: parsed.level })
            }
        },
        onStderr: (data) => {
            data.split('\n').forEach(line => {
                if (line.trim()) broadcast({ type: 'log', line: line.trim(), level: 'error' })
            })
        },
    })

    runningProcess = proc
    runningMode = mode

    proc.on('close', (code) => {
        const exitCode = taskExitCode !== null ? taskExitCode : code
        const status = getBuildStatus(exitCode)
        const durationMs = Date.now() - startTime

        broadcast({ type: 'status', status, text: `退出码: ${exitCode} (${formatDuration(durationMs)})`, code: exitCode })
        broadcast({ type: 'done', code: exitCode, mode, durationMs })

        if (mode === 'flash-keil' && exitCode === 0) {
            for (const notice of getKeilFlashNotice(exitCode)) {
                broadcast({ type: 'log', line: notice.line, level: notice.level })
            }
        }

        const hexPath = getHexPath(cfg)
        if (exitCode === 0 && fs.existsSync(hexPath)) {
            broadcast({ type: 'log', line: `[INFO] HEX 输出: ${hexPath}`, level: 'info' })
        }

        runningProcess = null
        runningMode = null
    })

    proc.on('error', (err) => {
        runningProcess = null
        runningMode = null
        broadcast({ type: 'log', line: `[FATAL] ${err.message}`, level: 'error' })
        broadcast({ type: 'status', status: 'error', text: err.message })
    })

    json(res, 200, { ok: true, mode })
}

async function runPipeline(cfg, doFlash) {
    const projectDir = cfg.projectDir
    const projectFull = cfg.projectFull
    const existingFiles = fs.readdirSync(projectDir).filter(f =>
        ['.c', '.h', '.uvproj'].includes(path.extname(f).toLowerCase())
    )
    const maxRounds = cfg.aiMaxRepairRounds || 3

    const runBuild = () => {
        return new Promise((resolve) => {
            const { scriptPath, args } = createBuildTask(cfg, 'build')
            broadcast({ type: 'log', line: '[PIPE] 正在编译...', level: 'info' })
            const startTime = Date.now()
            const { proc } = runPowerShell(scriptPath, args, {
                cwd: SCRIPT_DIR,
                onStdout: (data) => {
                    data.split('\n').forEach(line => {
                        const parsed = parseBuildOutput(line)
                        if (parsed) {
                            broadcast({ type: 'log', line: parsed.trimmed, level: parsed.level })
                        }
                    })
                },
                onStderr: (data) => {
                    data.split('\n').forEach(line => {
                        if (line.trim()) broadcast({ type: 'log', line: line.trim(), level: 'error' })
                    })
                },
            })

            let buildLog = ''
            proc.stdout.on('data', d => { buildLog += d.toString() })
            proc.stderr.on('data', d => { buildLog += d.toString() })

            runningProcess = proc
            runningMode = 'pipeline-build'
            proc.on('close', (code) => {
                runningProcess = null
                runningMode = null
                const status = getBuildStatus(code)
                const durationMs = Date.now() - startTime
                broadcast({ type: 'log', line: `[PIPE] 编译: ${status} (${formatDuration(durationMs)})`, level: code === 0 ? 'success' : 'warn' })
                resolve({ exitCode: code, status, buildLog, durationMs })
            })
            proc.on('error', (err) => {
                runningProcess = null
                runningMode = null
                resolve({ exitCode: -1, status: 'error', buildLog: err.message })
            })
        })
    }

    const doRepair = async (buildLog) => {
        for (let round = 1; round <= maxRounds; round++) {
            broadcast({ type: 'log', line: `[PIPE] AI 修复第 ${round}/${maxRounds} 轮...`, level: 'info' })
            broadcast({ type: 'status', status: 'running', text: `AI 修复中 (${round}/${maxRounds})...` })
            const task = require('./agent/repair').createRepairTask(buildLog, projectDir, existingFiles, maxRounds, round)
            if (!task) { broadcast({ type: 'log', line: '[PIPE] 无需修复', level: 'info' }); return false }
            const { proc } = runOpenCode(task.args, { cwd: projectDir, timeout: 300000 })
            runningProcess = proc
            runningMode = 'pipeline-repair'
            let repairOutput = ''
            proc.stdout.on('data', d => {
                const t = d.toString()
                repairOutput += t
                t.split('\n').forEach(line => {
                    const clean = line.replace(/\x1b\[[0-9;]*m/g, '').trim()
                    if (clean) broadcast({ type: 'log', line: '[FIX] ' + clean, level: 'info' })
                })
            })
            proc.stderr.on('data', d => {
                const t = d.toString()
                repairOutput += t
                t.split('\n').forEach(line => {
                    const clean = line.replace(/\x1b\[[0-9;]*m/g, '').trim()
                    if (clean) broadcast({ type: 'log', line: '[FIX] ' + clean, level: 'warn' })
                })
            })
            await new Promise(r => proc.on('close', r))
            runningProcess = null
            runningMode = null
            broadcast({ type: 'log', line: `[PIPE] 第 ${round} 轮修复完成，重新编译...`, level: 'info' })
            const buildResult = await runBuild()
            if (buildResult.exitCode === 0) return true
            if (buildResult.exitCode === 1) return true
            buildLog = buildResult.buildLog
        }
        return false
    }

    let buildResult = await runBuild()
    if (buildResult.exitCode !== 0 && buildResult.exitCode !== 1) {
        const repaired = await doRepair(buildResult.buildLog)
        if (repaired) {
            broadcast({ type: 'log', line: '[PIPE] AI 修复成功!', level: 'success' })
        } else {
            broadcast({ type: 'log', line: '[PIPE] AI 修复未能解决所有错误', level: 'error' })
            broadcast({ type: 'status', status: 'error', text: '流水线失败' })
            broadcast({ type: 'done', code: buildResult.exitCode, mode: 'pipeline', durationMs: Date.now() - buildResult.durationMs })
            return
        }
    }

    if (doFlash) {
        broadcast({ type: 'log', line: '[PIPE] 开始 Keil 烧录...', level: 'info' })
        broadcast({ type: 'status', status: 'running', text: '烧录中...' })
        const { scriptPath, args } = createBuildTask(cfg, 'flash-keil')
        const { proc } = runPowerShell(scriptPath, args, { cwd: SCRIPT_DIR,
            onStdout: (d) => d.split('\n').forEach(l => { if (l.trim()) broadcast({ type: 'log', line: l.trim(), level: 'info' }) }),
            onStderr: (d) => d.split('\n').forEach(l => { if (l.trim()) broadcast({ type: 'log', line: l.trim(), level: 'warn' }) }),
        })
        runningProcess = proc
        runningMode = 'pipeline-flash'
        proc.on('close', (code) => {
            runningProcess = null
            runningMode = null
            broadcast({ type: 'log', line: code === 0 ? '[PIPE] 烧录完成!' : '[PIPE] 烧录失败', level: code === 0 ? 'success' : 'error' })
            broadcast({ type: 'status', status: code === 0 ? 'success' : 'error', text: '流水线完成' })
            broadcast({ type: 'done', code, mode: 'pipeline' })
        })
        proc.on('error', (err) => {
            runningProcess = null; runningMode = null
            broadcast({ type: 'log', line: `[PIPE] ${err.message}`, level: 'error' })
            broadcast({ type: 'done', code: -1, mode: 'pipeline' })
        })
    } else {
        broadcast({ type: 'status', status: 'success', text: '流水线完成' })
        broadcast({ type: 'done', code: 0, mode: 'pipeline' })
    }
}

const server = http.createServer((req, res) => {
    // SSE
    if (req.url === '/api/stream') {
        res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            'Connection': 'keep-alive',
            'Access-Control-Allow-Origin': '*',
        })
        res.write('\n')
        addClient(res)
        req.on('close', () => removeClient(res))
        return
    }

    // Build (Keil compile)
    if (req.url === '/api/build' && req.method === 'POST') {
        runTask(req, res, 'build')
        return
    }

    // Keil Flash (redirected from old /api/flash)
    if ((req.url === '/api/flash' || req.url === '/api/flash-keil') && req.method === 'POST') {
        runTask(req, res, 'flash-keil')
        return
    }

    // Environment check
    if (req.url === '/api/env' && req.method === 'GET') {
        const env = checkEnvironment()
        json(res, 200, env)
        return
    }

    // Device scan
    if (req.url === '/api/devices' && req.method === 'GET') {
        const devices = scanDevices()
        json(res, 200, devices)
        return
    }

    // Chip detect
    if (req.url === '/api/chip/detect' && req.method === 'POST') {
        if (runningProcess) return json(res, 409, { error: '已有任务在运行中' })
        let body = ''
        req.on('data', c => body += c)
        req.on('end', () => {
            const { port } = JSON.parse(body)
            if (!port) return json(res, 400, { error: '缺少 port 参数' })
            const burnPy = path.join(SCRIPT_DIR, 'tools', 'burn.py')
            broadcast({ type: 'status', status: 'running', text: `检测芯片 @ ${port}...` })
            broadcast({ type: 'clear' })
            broadcast({ type: 'log', line: `[INFO] 检测芯片: ${port}`, level: 'info' })
            try {
                const { execSync } = require('child_process')
                const output = execSync(`python "${burnPy}" detect --port ${port}`, {
                    timeout: 20000, stdio: 'pipe', encoding: 'utf-8'
                })
                const result = JSON.parse(output)
                if (result.chip && result.chip !== 'unknown') {
                    broadcast({ type: 'log', line: `[OK] 检测到芯片: ${result.chip}`, level: 'success' })
                    broadcast({ type: 'log', line: `[OK] 协议: ${result.protocol || 'auto'}`, level: 'info' })
                } else {
                    broadcast({ type: 'log', line: `[WARN] 未识别芯片类型`, level: 'warn' })
                }
                broadcast({ type: 'status', status: 'idle', text: '就绪' })
                json(res, 200, result)
            } catch (e) {
                broadcast({ type: 'log', line: `[ERROR] ${e.message}`, level: 'error' })
                broadcast({ type: 'status', status: 'error', text: e.message })
                json(res, 500, { ok: false, error: e.message })
            }
        })
        return
    }

    // STC Burn
    if (req.url === '/api/burn' && req.method === 'POST') {
        if (runningProcess) return json(res, 409, { error: '已有任务在运行中' })
        let body = ''
        req.on('data', c => body += c)
        req.on('end', () => {
            const { port, hex, chip } = JSON.parse(body)
            if (!port || !hex) return json(res, 400, { error: '缺少 port 或 hex 参数' })
            const cfg = readConfig(CONFIG_PATH)
            const burnPy = path.join(SCRIPT_DIR, 'tools', 'burn.py')
            const args = ['flash', '--port', port, '--hex', hex]
            if (chip && chip !== 'auto') args.push('--chip', chip)
            broadcast({ type: 'status', status: 'running', text: `STC 烧录 @ ${port}...` })
            broadcast({ type: 'clear' })
            broadcast({ type: 'log', line: `[INFO] 烧录 HEX: ${hex}`, level: 'info' })
            broadcast({ type: 'log', line: `[INFO] 端口: ${port}`, level: 'info' })
            if (chip) broadcast({ type: 'log', line: `[INFO] 芯片: ${chip}`, level: 'info' })
            const startTime = Date.now()
            const { proc } = runPython(burnPy, args, {
                cwd: SCRIPT_DIR,
                onStdout: (data) => {
                    data.split('\n').forEach(line => {
                        if (line.trim()) {
                            broadcast({ type: 'log', line: line.trim(), level: 'info' })
                        }
                    })
                },
                onStderr: (data) => {
                    data.split('\n').forEach(line => {
                        if (line.trim()) {
                            broadcast({ type: 'log', line: '[STC] ' + line.trim(), level: 'warn' })
                        }
                    })
                },
            })
            runningProcess = proc
            runningMode = 'burn'
            proc.on('close', (code) => {
                const durationMs = Date.now() - startTime
                const status = code === 0 ? 'success' : 'error'
                broadcast({ type: 'status', status, text: `退出码: ${code} (${formatDuration(durationMs)})` })
                broadcast({ type: 'log', line: code === 0 ? '[OK] 烧录完成!' : `[ERROR] 烧录失败 (退出码: ${code})`, level: code === 0 ? 'success' : 'error' })
                broadcast({ type: 'done', code, mode: 'burn', durationMs })
                runningProcess = null
                runningMode = null
            })
            proc.on('error', (err) => {
                runningProcess = null
                runningMode = null
                broadcast({ type: 'log', line: `[FATAL] ${err.message}`, level: 'error' })
                broadcast({ type: 'status', status: 'error', text: err.message })
            })
            json(res, 200, { ok: true, mode: 'burn' })
        })
        return
    }

    // List supported chips
    if (req.url === '/api/chip/list-chips') {
        try {
            const burnPy = path.join(SCRIPT_DIR, 'tools', 'burn.py')
            const { execSync } = require('child_process')
            const output = execSync(`python "${burnPy}" list-chips`, { timeout: 5000, stdio: 'pipe', encoding: 'utf-8' })
            json(res, 200, JSON.parse(output))
        } catch (e) {
            json(res, 500, { ok: false, error: e.message, chips: ['auto', 'stc89c5xrc'] })
        }
        return
    }

    // AI Code Generation
    if (req.url === '/api/ai/generate' && req.method === 'POST') {
        if (runningProcess) return json(res, 409, { error: '已有任务在运行中' })
        let body = ''
        req.on('data', c => body += c)
        req.on('end', () => {
            let data
            try { data = JSON.parse(body) } catch (e) { return json(res, 400, { error: '无效 JSON' }) }
            const prompt = data.prompt
            if (!prompt || !prompt.trim()) return json(res, 400, { error: '缺少 prompt' })
            const cfg = readConfig(CONFIG_PATH)
            const chip = data.chip || cfg.defaultChip || 'stc89c52rc'
            const aiMode = cfg.aiMode || 'open'
            if (aiMode === 'strict') return json(res, 403, { error: 'AI 模式为 strict，禁止代码生成' })
            const projectDir = cfg.projectDir
            if (!projectDir || !fs.existsSync(projectDir)) return json(res, 400, { error: '项目目录不存在' })
            const snapshotDir = path.join(SCRIPT_DIR, cfg.snapshotDir || 'snapshots')
            fs.mkdirSync(snapshotDir, { recursive: true })
            const existingFiles = fs.readdirSync(projectDir).filter(f => ['.c', '.h', '.uvproj'].includes(path.extname(f).toLowerCase()))
            const snap = snapshotProject(projectDir, snapshotDir)
            const task = createGenerateTask(prompt, chip, projectDir, snapshotDir, existingFiles)
            broadcast({ type: 'status', status: 'running', text: 'AI 生成代码中...' })
            broadcast({ type: 'clear' })
            broadcast({ type: 'log', line: `[AI] 提示词: ${prompt.substring(0, 80)}...`, level: 'info' })
            broadcast({ type: 'log', line: `[AI] 芯片: ${chip}`, level: 'info' })
            broadcast({ type: 'log', line: `[AI] 快照: ${snap.timestamp}`, level: 'info' })
            broadcast({ type: 'log', line: `[AI] 任务文件: ${task.taskFile}`, level: 'info' })
            broadcast({ type: 'log', line: `[AI] 调用 opencode 进行代码生成...`, level: 'info' })
            const startTime = Date.now()
            const { proc } = runOpenCode(task.args, {
                cwd: projectDir,
                inactivityTimeout: 60000,
                onInactivityTimeout: () => {
                    broadcast({ type: 'log', line: '[AI] 60 秒没有输出，已自动终止。请重试，或使用“编译/一键流水线”验证生成结果。', level: 'warn' })
                },
                onStdout: (data) => {
                    data.split('\n').forEach(line => {
                        const clean = line.replace(/\x1b\[[0-9;]*m/g, '').trim()
                        if (clean) broadcast({ type: 'log', line: '[AI] ' + clean, level: 'info' })
                    })
                },
                onStderr: (data) => {
                    data.split('\n').forEach(line => {
                        const clean = line.replace(/\x1b\[[0-9;]*m/g, '').trim()
                        if (clean) broadcast({ type: 'log', line: '[AI] ' + clean, level: 'warn' })
                    })
                },
            })
            runningProcess = proc
            runningMode = 'ai-generate'
            proc.on('close', (code) => {
                const durationMs = Date.now() - startTime
                const diff = computeDiff(projectDir, snap.snapPath)
                broadcast({ type: 'log', line: `[AI] opencode 退出码: ${code}`, level: code === 0 ? 'success' : 'warn' })
                if (diff.length > 0) {
                    broadcast({ type: 'log', line: '[AI] 文件变更:', level: 'info' })
                    for (const d of diff) {
                        broadcast({ type: 'log', line: `  ${d.status}: ${d.file} (${d.linesChanged > 0 ? '+' : ''}${d.linesChanged} lines)`, level: 'info' })
                    }
                } else {
                    broadcast({ type: 'log', line: '[AI] 无文件变更', level: 'info' })
                }
                const status = code === 0 ? 'success' : 'warn'
                broadcast({ type: 'status', status, text: `AI 生成完成 (${formatDuration(durationMs)})` })
                broadcast({ type: 'done', code, mode: 'ai-generate', durationMs, diff })
                runningProcess = null
                runningMode = null
            })
            proc.on('error', (err) => {
                runningProcess = null
                runningMode = null
                broadcast({ type: 'log', line: `[AI ERROR] ${err.message}`, level: 'error' })
                broadcast({ type: 'status', status: 'error', text: err.message })
            })
            json(res, 200, { ok: true, mode: 'ai-generate', snapshot: snap.timestamp })
        })
        return
    }

    // AI Pipeline (build → repair → build → flash)
    if (req.url === '/api/pipeline' && req.method === 'POST') {
        if (runningProcess) return json(res, 409, { error: '已有任务在运行中' })
        let body = ''
        req.on('data', c => body += c)
        req.on('end', () => {
            let data = {}
            try { data = JSON.parse(body || '{}') } catch {}
            const cfg = readConfig(CONFIG_PATH)
            const doFlash = data.flash || false
            const projectFull = cfg.projectFull
            broadcast({ type: 'status', status: 'running', text: 'AI 流水线启动...' })
            broadcast({ type: 'clear' })
            broadcast({ type: 'log', line: '[PIPE] 启动一键流水线', level: 'info' })
            broadcast({ type: 'log', line: `[PIPE] 项目: ${projectFull}`, level: 'info' })
            if (doFlash) broadcast({ type: 'log', line: '[PIPE] 模式: 编译 + AI修复 + 烧录', level: 'info' })
            else broadcast({ type: 'log', line: '[PIPE] 模式: 编译 + AI修复', level: 'info' })
            runPipeline(cfg, doFlash)
            json(res, 200, { ok: true, mode: 'pipeline' })
        })
        return
    }

    // Cancel
    if (req.url === '/api/cancel' && req.method === 'POST') {
        if (runningProcess) {
            killProcessTree(runningProcess)
            runningProcess = null
            runningMode = null
            broadcast({ type: 'status', status: 'cancelled', text: '已取消' })
        }
        json(res, 200, { ok: true })
        return
    }

    // Config GET
    if (req.url === '/api/config' && req.method === 'GET') {
        const cfg = readConfig(CONFIG_PATH)
        json(res, 200, cfg)
        return
    }

    // Config POST
    if (req.url === '/api/config' && req.method === 'POST') {
        let body = ''
        req.on('data', c => body += c)
        req.on('end', () => {
            try {
                const data = JSON.parse(body)
                writeConfig(CONFIG_PATH, data)
                json(res, 200, { ok: true })
            } catch (e) {
                json(res, 400, { error: e.message })
            }
        })
        return
    }

    // Static files
    serveStatic(req, res)
})

if (require.main === module) {
    server.listen(PORT, () => {
        console.log(`Keil C51 AI MCU Platform http://localhost:${PORT}`)
        const cfg = readConfig(CONFIG_PATH)
        console.log(`  UV4: ${cfg.uv4 || '-'}`)
        console.log(`  项目: ${cfg.projectFull || '-'}`)
        console.log(`  芯片: ${cfg.defaultChip || 'stc89c52rc'}`)
    })
}

module.exports = { server, checkEnvironment, scanDevices, CONFIG_PATH }
