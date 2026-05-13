const http = require('http')
const { test, describe, before, after } = require('node:test')
const assert = require('node:assert/strict')

const { readConfig, writeConfig, validateConfig, getProjectFullPath } = require('../lib/config')
const { sendSSE, addClient, removeClient, broadcast, getClientCount } = require('../lib/sse')
const { createBuildTask, parseBuildOutput, getBuildStatus, getHexPath, getKeilFlashNotice } = require('../lib/build-runner')
const { formatDuration, spawnProcess, buildOpenCodeCommand, withOpenCodeDefaults } = require('../lib/process-runner')

const CONFIG_PATH = require('path').join(__dirname, '..', 'config.psd1')

describe('config', () => {
    test('readConfig returns project fields', () => {
        const cfg = readConfig(CONFIG_PATH)
        assert.ok(cfg.uv4)
        assert.ok(cfg.projectDir)
        assert.ok(cfg.projectFile)
        assert.ok(cfg.projectFull)
    })

    test('getProjectFullPath joins dir and file', () => {
        const path = getProjectFullPath({ projectDir: 'C:\\test', projectFile: 'test.uvproj' })
        assert.ok(path.includes('test.uvproj'))
    })

    test('validateConfig catches invalid aiMode', () => {
        const { valid, errors } = validateConfig({ aiMode: 'invalid' })
        assert.equal(valid, false)
        assert.ok(errors.length > 0)
    })

    test('validateConfig accepts valid modes', () => {
        for (const mode of ['strict', 'project', 'open']) {
            const { valid } = validateConfig({ aiMode: mode })
            assert.equal(valid, true)
        }
    })
})

describe('build-runner', () => {
    test('createBuildTask returns script and args', () => {
        const cfg = { projectDir: 'C:\\test', projectFile: 'test.uvproj' }
        const task = createBuildTask(cfg, 'build')
        assert.ok(task.scriptPath)
        assert.ok(task.args.includes('-Project'))
        const projectArg = task.args[task.args.indexOf('-Project') + 1]
        assert.ok(projectArg.includes('.uvproj'))
    })

    test('createBuildTask with flash adds -Flash', () => {
        const cfg = { projectDir: 'C:\\test', projectFile: 'test.uvproj' }
        const task = createBuildTask(cfg, 'flash-keil')
        assert.ok(task.args.some(a => a === '-Flash'))
    })

    test('parseBuildOutput detects exit code', () => {
        const result = parseBuildOutput('EXIT_CODE:0')
        assert.equal(result.exitCode, 0)
    })

    test('parseBuildOutput detects errors', () => {
        const result = parseBuildOutput('ERROR: test error')
        assert.equal(result.level, 'error')
    })

    test('parseBuildOutput detects warnings', () => {
        const result = parseBuildOutput('WARNING: something')
        assert.equal(result.level, 'warn')
    })

    test('parseBuildOutput returns null for empty', () => {
        assert.equal(parseBuildOutput(''), null)
        assert.equal(parseBuildOutput('  '), null)
    })

    test('getBuildStatus maps exit codes', () => {
        assert.equal(getBuildStatus(0), 'success')
        assert.equal(getBuildStatus(1), 'warn')
        assert.equal(getBuildStatus(2), 'error')
        assert.equal(getBuildStatus(42), 'error')
    })

    test('getHexPath returns valid path', () => {
        const cfg = { projectDir: 'C:\\test', projectFile: 'project.uvproj', outputDir: 'out' }
        const hex = getHexPath(cfg)
        assert.ok(hex.includes('project.hex'))
        assert.ok(hex.includes('out'))
    })

    test('getKeilFlashNotice does not claim verified hardware flashing', () => {
        const notice = getKeilFlashNotice(0).map(item => item.line).join('\n')
        assert.ok(notice.includes('未验证硬件写入'))
        assert.ok(notice.includes('STC 烧录'))
        assert.equal(notice.includes('Keil 烧录完成'), false)
    })

    test('getKeilFlashNotice returns nothing for failed Keil command', () => {
        assert.equal(getKeilFlashNotice(2), null)
    })
})

describe('process-runner', () => {
    test('formatDuration formats milliseconds', () => {
        assert.equal(formatDuration(61000), '1:01')
        assert.equal(formatDuration(5000), '0:05')
        assert.equal(formatDuration(120000), '2:00')
    })

    test('buildOpenCodeCommand resolves cmd shims to node script', () => {
        const result = buildOpenCodeCommand('C:\\Users\\test\\AppData\\Roaming\\npm\\opencode.cmd', ['run', 'hello'])
        assert.equal(result.command, 'node')
        assert.ok(result.args[0].includes('node_modules\\opencode-ai\\bin\\opencode'))
        assert.deepEqual(result.args.slice(1), ['run', 'hello'])
    })

    test('withOpenCodeDefaults isolates opencode and skips run permissions', () => {
        assert.deepEqual(
            withOpenCodeDefaults(['run', '--file', 'task.txt', 'go']),
            ['--pure', 'run', '--dangerously-skip-permissions', '--file', 'task.txt', 'go']
        )
    })

    test('spawnProcess kills silent process after inactivity timeout', async () => {
        const { proc } = spawnProcess(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], {
            inactivityTimeout: 100,
            windowsHide: true,
        })
        const result = await new Promise((resolve) => {
            const timer = setTimeout(() => resolve('timeout'), 1500)
            proc.on('close', (code, signal) => {
                clearTimeout(timer)
                resolve({ code, signal })
            })
        })
        assert.notEqual(result, 'timeout')
    })

    test('spawnProcess can close stdin for CLIs that wait for EOF', async () => {
        let output = ''
        const script = 'process.stdin.resume(); process.stdin.on("end", () => { console.log("stdin closed") })'
        const { proc } = spawnProcess(process.execPath, ['-e', script], {
            closeStdin: true,
            windowsHide: true,
            onStdout: data => output += data,
        })
        const result = await new Promise((resolve) => {
            const timer = setTimeout(() => resolve('timeout'), 1500)
            proc.on('close', (code) => {
                clearTimeout(timer)
                resolve({ code })
            })
        })
        assert.notEqual(result, 'timeout')
        assert.ok(output.includes('stdin closed'))
    })
})

describe('sse', () => {
    test('getClientCount starts at 0', () => {
        const count = getClientCount()
        assert.ok(typeof count === 'number')
    })
})
