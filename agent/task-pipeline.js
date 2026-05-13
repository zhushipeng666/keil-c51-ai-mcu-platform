const fs = require('fs')
const path = require('path')
const { execSync } = require('child_process')
const { runOpenCode, formatDuration } = require('../lib/process-runner')
const { createBuildTask, parseBuildOutput, getBuildStatus } = require('../lib/build-runner')
const { runRepair } = require('./repair')

const EVENTS = {
    idle: '就绪',
    building: '编译中...',
    repairing: 'AI 修复中...',
    flashing: '烧录中...',
    done: '完成',
    failed: '失败',
}

function createPipelineTask(cfg, chip, onEvent) {
    const projectDir = cfg.projectDir
    const projectFull = cfg.projectFull
    const existingFiles = fs.readdirSync(projectDir).filter(f =>
        ['.c', '.h', '.uvproj'].includes(path.extname(f).toLowerCase())
    )
    const maxRepairRounds = cfg.aiMaxRepairRounds || 3

    const pipeline = {
        steps: [],
        startTime: Date.now(),
        projectDir,
        projectFull,
        chip,
    }

    const emit = (event, data = {}) => {
        onEvent && onEvent({ event, ...data, timestamp: Date.now() - pipeline.startTime })
    }

    return {
        pipeline,
        emit,
        existingFiles,
        maxRepairRounds,
    }
}

function runBuildStep(pipelineObj) {
    const { pipeline, emit, existingFiles } = pipelineObj

    return new Promise((resolve) => {
        emit('build-start')
        const cfg = {
            projectDir: pipeline.projectDir,
            projectFile: path.basename(pipeline.projectFull),
        }
        const task = createBuildTask(cfg, 'build')

        const { spawn } = require('child_process')
        const proc = spawn('powershell.exe', [
            '-ExecutionPolicy', 'Bypass', '-File', task.scriptPath,
            '-Project', task.projectFull,
        ], { cwd: pipeline.projectDir })

        let buildLog = ''
        proc.stdout.on('data', (d) => {
            const text = d.toString()
            buildLog += text
            emit('build-output', { text })
        })
        proc.stderr.on('data', (d) => {
            const text = d.toString()
            buildLog += text
            emit('build-output', { text })
        })

        proc.on('close', (exitCode) => {
            const status = getBuildStatus(exitCode)
            emit('build-end', { exitCode, status, buildLog })
            resolve({ exitCode, status, buildLog })
        })

        proc.on('error', (err) => {
            emit('build-error', { error: err.message })
            resolve({ exitCode: -1, status: 'error', buildLog: err.message })
        })
    })
}

async function runRepairStep(pipelineObj, buildLog, exitCode, round = 1) {
    const { pipeline, emit, existingFiles, maxRepairRounds } = pipelineObj

    if (exitCode === 0) {
        emit('repair-skip')
        return { repaired: true }
    }

    if (round > maxRepairRounds) {
        emit('repair-max')
        return { repaired: false, reason: 'max rounds exceeded' }
    }

    emit('repair-start', { round, maxRounds: maxRepairRounds })

    try {
        const result = await runRepair(buildLog, pipeline.projectDir, existingFiles, round, maxRepairRounds)
        emit('repair-end', { round, ok: result.ok })

        if (result.ok) {
            emit('rebuild-needed')
            const buildResult = await runBuildStep(pipelineObj)
            if (buildResult.exitCode !== 0) {
                return runRepairStep(pipelineObj, buildResult.buildLog, buildResult.exitCode, round + 1)
            }
            return { repaired: true, rounds: round }
        }

        return { repaired: false, rounds: round, error: result.error }
    } catch (e) {
        emit('repair-error', { error: e.message })
        return { repaired: false, error: e.message }
    }
}

function runFlashStep(pipelineObj, mode = 'keil') {
    const { pipeline, emit } = pipelineObj

    return new Promise((resolve) => {
        emit('flash-start', { mode })
        const cfg = {
            projectDir: pipeline.projectDir,
            projectFile: path.basename(pipeline.projectFull),
        }
        const task = createBuildTask(cfg, mode === 'stc' ? 'flash-stc' : 'flash-keil')

        const { spawn } = require('child_process')
        const proc = spawn('powershell.exe', [
            '-ExecutionPolicy', 'Bypass', '-File', task.scriptPath,
            task.args.join(' '),
        ], { cwd: pipeline.projectDir, shell: true })

        let output = ''
        proc.stdout.on('data', (d) => {
            const text = d.toString()
            output += text
            emit('flash-output', { text })
        })
        proc.stderr.on('data', (d) => {
            const text = d.toString()
            output += text
            emit('flash-output', { text })
        })

        proc.on('close', (code) => {
            emit('flash-end', { exitCode: code, ok: code === 0 })
            resolve({ ok: code === 0, exitCode: code })
        })

        proc.on('error', (err) => {
            emit('flash-error', { error: err.message })
            resolve({ ok: false, error: err.message })
        })
    })
}

module.exports = {
    createPipelineTask,
    runBuildStep,
    runRepairStep,
    runFlashStep,
    EVENTS,
}
