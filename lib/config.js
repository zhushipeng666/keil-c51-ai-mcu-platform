const fs = require('fs')
const path = require('path')

const DEFAULT_CONFIG = {
    UV4Path: 'D:\\Keil5_C51\\UV4\\UV4.exe',
    ProjectPath: 'E:\\keil_c51_build\\demo',
    ProjectFile: 'project.uvproj',
    OutputDir: 'out',
    LogDir: 'logs',
    SnapshotDir: 'snapshots',
    LicenseRetryMax: 10,
    LicenseRetryWait: 60,
    DefaultChip: 'stc89c52rc',
    DefaultPort: 'auto',
    BurnTool: 'stcgal',
    PythonPath: 'python',
    OpenCodePath: 'opencode',
    AiMode: 'open',
    AiAllowProjectWrite: true,
    AiAllowToolEdit: true,
    AiMaxRepairRounds: 3,
}

function readConfig(configPath) {
    const content = fs.readFileSync(configPath, 'utf-8')
    const cfg = {}
    const patterns = {
        uv4: /UV4Path\s*=\s*"([^"]+)"/,
        projectDir: /ProjectPath\s*=\s*"([^"]+)"/,
        projectFile: /ProjectFile\s*=\s*"([^"]+)"/,
        outputDir: /OutputDir\s*=\s*"([^"]+)"/,
        logDir: /LogDir\s*=\s*"([^"]+)"/,
        snapshotDir: /SnapshotDir\s*=\s*"([^"]+)"/,
        licenseRetryMax: /LicenseRetryMax\s*=\s*(\d+)/,
        licenseRetryWait: /LicenseRetryWait\s*=\s*(\d+)/,
        defaultChip: /DefaultChip\s*=\s*"([^"]+)"/,
        defaultPort: /DefaultPort\s*=\s*"([^"]+)"/,
        burnTool: /BurnTool\s*=\s*"([^"]+)"/,
        pythonPath: /PythonPath\s*=\s*"([^"]+)"/,
        openCodePath: /OpenCodePath\s*=\s*"([^"]+)"/,
        aiMode: /AiMode\s*=\s*"([^"]+)"/,
        aiAllowProjectWrite: /AiAllowProjectWrite\s*=\s*\$?(true|false)/i,
        aiAllowToolEdit: /AiAllowToolEdit\s*=\s*\$?(true|false)/i,
        aiMaxRepairRounds: /AiMaxRepairRounds\s*=\s*(\d+)/,
    }

    const m = content.match(patterns.uv4)
    if (m) cfg.uv4 = m[1]
    const pd = content.match(patterns.projectDir)
    if (pd) cfg.projectDir = pd[1]
    const pf = content.match(patterns.projectFile)
    if (pf) cfg.projectFile = pf[1]
    const od = content.match(patterns.outputDir)
    if (od) cfg.outputDir = od[1]
    const ld = content.match(patterns.logDir)
    if (ld) cfg.logDir = ld[1]
    const sd = content.match(patterns.snapshotDir)
    if (sd) cfg.snapshotDir = sd[1]
    const lrm = content.match(patterns.licenseRetryMax)
    if (lrm) cfg.licenseRetryMax = parseInt(lrm[1], 10)
    const lrw = content.match(patterns.licenseRetryWait)
    if (lrw) cfg.licenseRetryWait = parseInt(lrw[1], 10)
    const dc = content.match(patterns.defaultChip)
    if (dc) cfg.defaultChip = dc[1]
    const dp = content.match(patterns.defaultPort)
    if (dp) cfg.defaultPort = dp[1]
    const bt = content.match(patterns.burnTool)
    if (bt) cfg.burnTool = bt[1]
    const pp = content.match(patterns.pythonPath)
    if (pp) cfg.pythonPath = pp[1]
    const oc = content.match(patterns.openCodePath)
    if (oc) cfg.openCodePath = oc[1]
    const am = content.match(patterns.aiMode)
    if (am) cfg.aiMode = am[1]
    const apw = content.match(patterns.aiAllowProjectWrite)
    if (apw) cfg.aiAllowProjectWrite = apw[1].toLowerCase() === 'true'
    const ate = content.match(patterns.aiAllowToolEdit)
    if (ate) cfg.aiAllowToolEdit = ate[1].toLowerCase() === 'true'
    const amr = content.match(patterns.aiMaxRepairRounds)
    if (amr) cfg.aiMaxRepairRounds = parseInt(amr[1], 10)

    cfg.projectFull = path.join(
        cfg.projectDir || DEFAULT_CONFIG.ProjectPath,
        cfg.projectFile || DEFAULT_CONFIG.ProjectFile
    )
    return cfg
}

function writeConfig(configPath, patch) {
    let content = fs.readFileSync(configPath, 'utf-8')
    const fieldMap = {
        projectPath: ['ProjectPath', 'ProjectPath\s*=\s*"[^"]*"'],
        projectFile: ['ProjectFile', 'ProjectFile\s*=\s*"[^"]*"'],
        uv4Path: ['UV4Path', 'UV4Path\s*=\s*"[^"]*"'],
        outputDir: ['OutputDir', 'OutputDir\s*=\s*"[^"]*"'],
        logDir: ['LogDir', 'LogDir\s*=\s*"[^"]*"'],
        snapshotDir: ['SnapshotDir', 'SnapshotDir\s*=\s*"[^"]*"'],
        defaultChip: ['DefaultChip', 'DefaultChip\s*=\s*"[^"]*"'],
        defaultPort: ['DefaultPort', 'DefaultPort\s*=\s*"[^"]*"'],
        burnTool: ['BurnTool', 'BurnTool\s*=\s*"[^"]*"'],
        pythonPath: ['PythonPath', 'PythonPath\s*=\s*"[^"]*"'],
        openCodePath: ['OpenCodePath', 'OpenCodePath\s*=\s*"[^"]*"'],
        aiMode: ['AiMode', 'AiMode\s*=\s*"[^"]*"'],
    }
    const intMap = {
        licenseRetryMax: ['LicenseRetryMax', /LicenseRetryMax\s*=\s*\d+/],
        licenseRetryWait: ['LicenseRetryWait', /LicenseRetryWait\s*=\s*\d+/],
        aiMaxRepairRounds: ['AiMaxRepairRounds', /AiMaxRepairRounds\s*=\s*\d+/],
    }
    const boolMap = {
        aiAllowProjectWrite: ['AiAllowProjectWrite'],
        aiAllowToolEdit: ['AiAllowToolEdit'],
    }

    for (const [key, [fieldName, pattern]] of Object.entries(fieldMap)) {
        if (patch[key] !== undefined) {
            if (content.match(new RegExp(pattern.source))) {
                content = content.replace(new RegExp(pattern.source), `${fieldName}\s*=\s*"${patch[key]}"`)
            } else {
                content = content.replace(/@\{/, `@{\n    ${fieldName.padEnd(20)} = "${patch[key]}"`)
            }
        }
    }

    for (const [key, [fieldName, pattern]] of Object.entries(intMap)) {
        if (patch[key] !== undefined) {
            const val = parseInt(patch[key], 10)
            if (content.match(pattern)) {
                content = content.replace(pattern, `${fieldName}\s*=\s*${val}`)
            } else {
                content = content.replace(/@\{/, `@{\n    ${fieldName.padEnd(20)} = ${val}`)
            }
        }
    }

    for (const [key, [fieldName]] of Object.entries(boolMap)) {
        if (patch[key] !== undefined) {
            const val = patch[key] === true || patch[key] === 'true' || patch[key] === '$true'
            const strVal = val ? '$true' : '$false'
            const boolPattern = new RegExp(`${fieldName}\\s*=\\s*\\$?(true|false)`, 'i')
            if (content.match(boolPattern)) {
                content = content.replace(boolPattern, `${fieldName}\s*=\s*${strVal}`)
            } else {
                content = content.replace(/@\{/, `@{\n    ${fieldName.padEnd(20)} = ${strVal}`)
            }
        }
    }

    fs.writeFileSync(configPath, content, 'utf-8')
}

function validateConfig(config) {
    const warnings = []
    const errors = []

    if (config.uv4 && !fs.existsSync(config.uv4)) {
        warnings.push(`UV4.exe not found at: ${config.uv4}`)
    }
    if (config.projectFull && !fs.existsSync(config.projectFull)) {
        warnings.push(`Project file not found: ${config.projectFull}`)
    }
    if (config.projectDir && !fs.existsSync(config.projectDir)) {
        warnings.push(`Project directory not found: ${config.projectDir}`)
    }
    if (config.aiMode && !['strict', 'project', 'open'].includes(config.aiMode)) {
        errors.push(`Invalid AiMode '${config.aiMode}'. Must be strict, project, or open`)
    }

    return { valid: errors.length === 0, warnings, errors }
}

function getProjectFullPath(config) {
    return path.join(
        config.projectDir || DEFAULT_CONFIG.ProjectPath,
        config.projectFile || DEFAULT_CONFIG.ProjectFile
    )
}

function getOutputDir(config) {
    return path.join(config.projectDir || DEFAULT_CONFIG.ProjectPath, config.outputDir || DEFAULT_CONFIG.OutputDir)
}

function getLogDir(config) {
    return path.resolve(config.logDir || DEFAULT_CONFIG.LogDir)
}

function getSnapshotDir(config) {
    return path.resolve(config.snapshotDir || DEFAULT_CONFIG.SnapshotDir)
}

module.exports = {
    DEFAULT_CONFIG,
    readConfig,
    writeConfig,
    validateConfig,
    getProjectFullPath,
    getOutputDir,
    getLogDir,
    getSnapshotDir,
}
