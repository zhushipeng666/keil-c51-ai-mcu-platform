const path = require('path')
const { runPowerShell } = require('./process-runner')
const { getProjectFullPath, getOutputDir } = require('./config')

function createBuildTask(config, mode, options = {}) {
    const projectFull = getProjectFullPath(config)
    const scriptPath = path.join(__dirname, '..', 'stream_build.ps1')
    const args = ['-Project', projectFull]

    if (mode === 'flash' || mode === 'flash-keil') args.push('-Flash')
    if (options.clean) args.push('-Clean')
    if (options.target) args.push('-Target', options.target)

    return { scriptPath, args, projectFull }
}

function parseBuildOutput(line) {
    const trimmed = line.trim()
    if (!trimmed) return null

    let level = 'info'
    if (trimmed.startsWith('ERROR:')) {
        level = 'error'
    } else if (trimmed.startsWith('WARNING:') || trimmed.toLowerCase().includes('warning')) {
        level = 'warn'
    }

    let exitCode = null
    let result = null

    const ecMatch = trimmed.match(/^EXIT_CODE:(\d+)$/)
    if (ecMatch) {
        exitCode = parseInt(ecMatch[1], 10)
    }

    const resMatch = trimmed.match(/^RESULT:(.+)$/)
    if (resMatch) {
        result = resMatch[1]
    }

    return { trimmed, level, exitCode, result }
}

function getBuildStatus(exitCode) {
    if (exitCode === 0) return 'success'
    if (exitCode === 1) return 'warn'
    return 'error'
}

function getHexPath(config) {
    const outputDir = getOutputDir(config)
    const projectName = path.parse(config.projectFile || 'project.uvproj').name
    return path.join(outputDir, `${projectName}.hex`)
}

function getKeilFlashNotice(exitCode) {
    if (exitCode !== 0) return null
    return [
        { line: '========================================', level: 'warn' },
        { line: '  Keil Flash 命令已完成，但未验证硬件写入', level: 'warn' },
        { line: '  如果未连接调试器/下载器，UV4 仍可能返回 0', level: 'warn' },
        { line: '  STC 芯片建议使用“扫描设备”后走 STC 烧录', level: 'warn' },
        { line: '========================================', level: 'warn' },
    ]
}

module.exports = {
    createBuildTask,
    parseBuildOutput,
    getBuildStatus,
    getHexPath,
    getKeilFlashNotice,
}
