const fs = require('fs')
const path = require('path')
const os = require('os')
const { runOpenCode } = require('../lib/process-runner')

function buildRepairPrompt(buildLog, projectDir, existingFiles, maxRounds, currentRound) {
    const errorLines = buildLog.split('\n').filter(l =>
        l.includes('error') || l.includes('Error') || l.includes('WARNING') || l.includes('Warning')
    ).join('\n')

    return [
        'You are fixing Keil C51 compilation errors in an 8051 MCU project.',
        `Project directory: ${projectDir}`,
        `This is repair round ${currentRound} of maximum ${maxRounds}.`,
        '',
        'Build output with errors:',
        '```',
        buildLog,
        '```',
        '',
        'Instructions:',
        '1. Read the source files that have errors',
        '2. Fix ONLY the errors shown in the build output',
        '3. Make minimal changes - do not rewrite working code',
        '4. Fix syntax errors, missing includes, type mismatches',
        '5. Fix Keil C51 specific errors (keyword usage, SFR access, etc.)',
        '6. Do NOT add new features or change logic unnecessarily',
        '7. Do NOT run shell commands, build commands, UV4, flash tools, or hardware detection',
        `8. This is attempt ${currentRound}/${maxRounds}`,
        '',
        existingFiles.length > 0
            ? `Existing files: ${existingFiles.join(', ')}\nRead files before modifying.`
            : '',
    ].filter(Boolean).join('\n')
}

function shouldRetry(buildLog, exitCode, currentRound, maxRounds) {
    if (currentRound >= maxRounds) return false
    if (exitCode === 0) return false
    const hasErrors = /error C\d+/i.test(buildLog) || /Error:\s/.test(buildLog)
    return hasErrors
}

function createRepairTask(buildLog, projectDir, existingFiles, maxRounds, currentRound) {
    if (!buildLog || !buildLog.trim()) {
        return null
    }

    const prompt = buildRepairPrompt(buildLog, projectDir, existingFiles, maxRounds, currentRound)
    const taskFile = path.join(os.tmpdir(), `keil-c51-repair-${Date.now()}-${currentRound}.txt`)
    fs.writeFileSync(taskFile, prompt, 'utf-8')
    return {
        taskFile,
        prompt,
        args: ['run', `Repair source files using the attached repair task. Do not run build, flash, shell, or hardware commands. This is round ${currentRound}.`, '--file', taskFile],
    }
}

function runRepair(buildLog, projectDir, existingFiles, round = 1, maxRounds = 3) {
    return new Promise((resolve) => {
        const task = createRepairTask(buildLog, projectDir, existingFiles, maxRounds, round)
        if (!task) {
            resolve({ ok: false, error: 'No repair task created' })
            return
        }

        const { proc } = runOpenCode(task.args, {
            cwd: projectDir,
            timeout: 300000,
        })

        let output = ''
        proc.stdout.on('data', (d) => { output += d.toString() })
        proc.stderr.on('data', (d) => { output += d.toString() })

        proc.on('close', (code) => {
            resolve({
                ok: code === 0,
                exitCode: code,
                round,
                output: output.slice(-2000),
            })
        })

        proc.on('error', (err) => {
            resolve({ ok: false, error: err.message, round })
        })
    })
}

module.exports = {
    buildRepairPrompt,
    shouldRetry,
    createRepairTask,
    runRepair,
}
