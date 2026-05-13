const fs = require('fs')
const path = require('path')

const AGENT_DIR = path.join(__dirname, '..', 'agent')
const TEMPLATES_DIR = path.join(AGENT_DIR, 'templates')

function getChipTemplate(chip) {
    const templates = {
        'stc89c52rc': 'stc89c52rc.c',
        'stc89c51rc': 'stc89c52rc.c',
        'stc89c5xrc': 'stc89c52rc.c',
        'stc12c5a': 'stc89c52rc.c',
        'stc15f': 'stc89c52rc.c',
        'stc8a': 'stc89c52rc.c',
        'stc8h': 'stc89c52rc.c',
    }
    const templateFile = templates[chip] || 'default.c'
    const templatePath = path.join(TEMPLATES_DIR, templateFile)
    if (fs.existsSync(templatePath)) {
        return fs.readFileSync(templatePath, 'utf-8')
    }
    const defaultPath = path.join(TEMPLATES_DIR, 'default.c')
    if (fs.existsSync(defaultPath)) {
        return fs.readFileSync(defaultPath, 'utf-8')
    }
    return null
}

function buildPrompt(userPrompt, chip, projectDir, existingFiles) {
    const chipInfo = getChipInfo(chip)
    let prompt = [
        `You are a Keil C51 embedded C developer for 8051 microcontrollers.`,
        ``,
        `Target chip: ${chip} (${chipInfo.desc})`,
        `Project directory: ${projectDir}`,
        `Compiler: Keil C51 (8051, little-endian, 8-bit)`,
        ``,
        `Key constraints:`,
        `- Use reg51.h or STC specific headers as appropriate`,
        `- Main entry point is void main(void)`,
        `- 8051 has limited RAM (128-256 bytes internal, up to 64K external)`,
        `- Code memory limited to chip-specific flash size`,
        `- Use sbit, sfr, sfr16 for SFR access on STC chips`,
        `- Declare interrupt functions with 'interrupt N' keyword`,
        `- Standard types: unsigned char, unsigned int, unsigned long`,
        `- Keil C51 extensions: _at_, bit, data, idata, xdata, code`,
        ``,
    ]
    if (existingFiles.length > 0) {
        prompt.push(`Existing project files:`)
        for (const f of existingFiles) {
            prompt.push(`  ${f}`)
        }
        prompt.push(``)
        prompt.push(`Read existing files first before modifying them. Integrate new code with existing code.`)
        prompt.push(``)
    } else {
        prompt.push(`Create a new Keil C51 project. Start with main.c as the entry point.`)
        prompt.push(``)
    }
    prompt.push(`User request:`)
    prompt.push(userPrompt)
    prompt.push(``)
    prompt.push(`Instructions:`)
    prompt.push(`1. Generate or modify C source files (.c) and headers (.h) in the project directory`)
    prompt.push(`2. Include proper comments explaining the code`)
    prompt.push(`3. Handle pin configurations (P0-P3), timers, interrupts, UART per the request`)
    prompt.push(`4. Ensure code is written for Keil C51 syntax, but Do NOT run build commands`)
    prompt.push(`5. Do NOT run shell commands, UV4, build scripts, flash tools, or hardware detection`)
    prompt.push(`6. Report what files were created or modified`)

    return prompt.join('\n')
}

function getChipInfo(chip) {
    const chips = {
        'stc89c52rc': { desc: 'STC89C52RC, 8K flash, 512B RAM, 4 timers, UART', flash: 8192, ram: 512 },
        'stc89c51rc': { desc: 'STC89C51RC, 4K flash, 512B RAM, 3 timers, UART', flash: 4096, ram: 512 },
        'stc89c5xrc': { desc: 'STC89C5xRC series, up to 64K flash, 1280B RAM', flash: 65536, ram: 1280 },
        'stc12c5a': { desc: 'STC12C5A60S2, 60K flash, 1280B RAM, 2 UARTs, ADC, PCA', flash: 61440, ram: 1280 },
        'stc15f': { desc: 'STC15F2K60S2, 60K flash, 2048B RAM, 2 UARTs, ADC, CCP', flash: 61440, ram: 2048 },
        'stc8a': { desc: 'STC8A8K64D4, 64K flash, 8192B RAM, 4 UARTs, ADC, DMA', flash: 65536, ram: 8192 },
        'stc8h': { desc: 'STC8H8K64U, 64K flash, 8192B RAM, USB, 4 UARTs', flash: 65536, ram: 8192 },
        'at89c51': { desc: 'AT89C51, 4K flash, 128B RAM, 2 timers, UART', flash: 4096, ram: 128 },
    }
    return chips[chip] || { desc: 'Generic 8051 MCU', flash: 65536, ram: 256 }
}

function snapshotProject(projectDir, snapshotDir) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
    const snapPath = path.join(snapshotDir, timestamp)
    fs.mkdirSync(snapPath, { recursive: true })

    const cFiles = []
    if (fs.existsSync(projectDir)) {
        const entries = fs.readdirSync(projectDir)
        for (const entry of entries) {
            const ext = path.extname(entry).toLowerCase()
            if (['.c', '.h', '.uvproj', '.uvopt'].includes(ext)) {
                const srcPath = path.join(projectDir, entry)
                const destPath = path.join(snapPath, entry)
                fs.copyFileSync(srcPath, destPath)
                cFiles.push(entry)
            }
        }
    }

    const manifest = {
        timestamp,
        projectDir,
        files: cFiles,
    }
    fs.writeFileSync(path.join(snapPath, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf-8')

    return { snapPath, files: cFiles, timestamp }
}

function computeDiff(projectDir, snapPath) {
    const results = []
    if (!fs.existsSync(snapPath)) return results

    const manifestPath = path.join(snapPath, 'manifest.json')
    if (!fs.existsSync(manifestPath)) return results

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'))
    const originalFiles = manifest.files || []

    for (const file of originalFiles) {
        const snapFile = path.join(snapPath, file)
        const currentFile = path.join(projectDir, file)
        if (!fs.existsSync(snapFile)) continue

        const original = fs.readFileSync(snapFile, 'utf-8')
        let current = ''
        let status = 'deleted'
        if (fs.existsSync(currentFile)) {
            current = fs.readFileSync(currentFile, 'utf-8')
            status = original === current ? 'unchanged' : 'modified'
        }

        if (status !== 'unchanged') {
            results.push({
                file,
                status,
                linesChanged: current.split('\n').length - original.split('\n').length,
            })
        }
    }

    for (const file of fs.readdirSync(projectDir)) {
        const ext = path.extname(file).toLowerCase()
        if (!['.c', '.h'].includes(ext)) continue
        if (!originalFiles.includes(file)) {
            results.push({
                file,
                status: 'created',
                linesChanged: fs.readFileSync(path.join(projectDir, file), 'utf-8').split('\n').length,
            })
        }
    }

    return results
}

function createGenerateTask(prompt, chip, projectDir, snapshotDir, existingFiles) {
    const fullPrompt = buildPrompt(prompt, chip, projectDir, existingFiles)

    const taskFile = path.join(snapshotDir, `task-${Date.now()}.txt`)
    fs.mkdirSync(path.dirname(taskFile), { recursive: true })
    fs.writeFileSync(taskFile, fullPrompt, 'utf-8')

    return {
        taskFile,
        prompt: fullPrompt,
        args: ['run', 'Follow the attached task file exactly. Modify source files only. Do not run build, flash, shell, or hardware commands.', '--file', taskFile],
    }
}

module.exports = {
    getChipTemplate,
    buildPrompt,
    getChipInfo,
    snapshotProject,
    computeDiff,
    createGenerateTask,
    TEMPLATES_DIR,
}
