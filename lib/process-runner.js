const { spawn, exec } = require('child_process')
const path = require('path')

function spawnProcess(command, args, options = {}) {
    const { closeStdin, inactivityTimeout, onInactivityTimeout, ...spawnOptions } = options
    const proc = spawn(command, args, {
        cwd: options.cwd || __dirname,
        stdio: ['pipe', 'pipe', 'pipe'],
        ...spawnOptions,
    })

    if (closeStdin && proc.stdin) {
        try { proc.stdin.end() } catch {}
    }

    let stdout = ''
    let stderr = ''
    let inactivityTimer = null

    const resetInactivityTimer = () => {
        if (!inactivityTimeout) return
        if (inactivityTimer) clearTimeout(inactivityTimer)
        inactivityTimer = setTimeout(() => {
            if (onInactivityTimeout) onInactivityTimeout(proc)
            killProcessTree(proc)
        }, inactivityTimeout)
    }

    resetInactivityTimer()

    if (options.onStdout) {
        proc.stdout.on('data', (data) => {
            resetInactivityTimer()
            const str = data.toString()
            stdout += str
            options.onStdout(str)
        })
    } else {
        proc.stdout.on('data', (data) => {
            resetInactivityTimer()
            stdout += data.toString()
        })
    }

    if (options.onStderr) {
        proc.stderr.on('data', (data) => {
            resetInactivityTimer()
            const str = data.toString()
            stderr += str
            options.onStderr(str)
        })
    } else {
        proc.stderr.on('data', (data) => {
            resetInactivityTimer()
            stderr += data.toString()
        })
    }

    proc.on('close', () => {
        if (inactivityTimer) clearTimeout(inactivityTimer)
    })

    return { proc, getStdout: () => stdout, getStderr: () => stderr }
}

function killProcessTree(proc) {
    if (!proc || !proc.pid) return

    const pid = proc.pid

    try {
        exec(`taskkill /PID ${pid} /T /F`, (err) => {
            if (err) {
                try { proc.kill('SIGKILL') } catch {}
            }
        })
    } catch {
        try { proc.kill('SIGKILL') } catch {}
    }
}

function runPowerShell(scriptPath, args = [], options = {}) {
    const { commandOverride, ...spawnOpts } = options
    if (commandOverride) {
        const psArgs = ['-ExecutionPolicy', 'Bypass', '-Command', commandOverride]
        return spawnProcess('powershell.exe', psArgs, spawnOpts)
    }
    const psArgs = ['-ExecutionPolicy', 'Bypass', '-File', scriptPath, ...args]
    return spawnProcess('powershell.exe', psArgs, spawnOpts)
}

function runPython(scriptPath, args = [], options = {}) {
    return spawnProcess('python', [scriptPath, ...args], options)
}

function buildOpenCodeCommand(opencodePath, args = []) {
    if (/\.cmd$/i.test(opencodePath)) {
        const scriptPath = path.join(path.dirname(opencodePath), 'node_modules', 'opencode-ai', 'bin', 'opencode')
        return { command: 'node', args: [scriptPath, ...args] }
    }
    return { command: opencodePath, args }
}

function withOpenCodePermissions(args = []) {
    if (args.includes('--dangerously-skip-permissions')) return args
    const runIndex = args.indexOf('run')
    if (runIndex === -1) return args
    return [
        ...args.slice(0, runIndex + 1),
        '--dangerously-skip-permissions',
        ...args.slice(runIndex + 1),
    ]
}

function withOpenCodeDefaults(args = []) {
    const isolatedArgs = args.includes('--pure') ? args : ['--pure', ...args]
    return withOpenCodePermissions(isolatedArgs)
}

function runOpenCode(args = [], options = {}) {
    const opencodePath = 'C:\\Users\\zhushipeng\\AppData\\Roaming\\npm\\opencode.cmd'
    const finalArgs = withOpenCodeDefaults(args)
    const cmd = buildOpenCodeCommand(opencodePath, finalArgs)
    return spawnProcess(cmd.command, cmd.args, {
        cwd: options.cwd || process.cwd(),
        closeStdin: true,
        windowsHide: true,
        ...options,
    })
}

function runCmd(command, args = [], options = {}) {
    return spawnProcess(command, args, options)
}

function formatDuration(ms) {
    const s = Math.floor(ms / 1000)
    const m = Math.floor(s / 60)
    const sec = s % 60
    return `${m}:${sec.toString().padStart(2, '0')}`
}

module.exports = {
    spawnProcess,
    killProcessTree,
    runPowerShell,
    runPython,
    runOpenCode,
    buildOpenCodeCommand,
    withOpenCodeDefaults,
    withOpenCodePermissions,
    runCmd,
    formatDuration,
}
