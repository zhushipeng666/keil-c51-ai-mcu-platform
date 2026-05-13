(() => {
const term = document.getElementById('terminal')
const statusDot = document.getElementById('statusDot')
const statusText = document.getElementById('statusText')
const timerEl = document.getElementById('timer')
const btnBuild = document.getElementById('btnBuild')
const btnFlashKeil = document.getElementById('btnFlashKeil')
const btnCancel = document.getElementById('btnCancel')
const btnEnv = document.getElementById('btnEnv')
const btnDevices = document.getElementById('btnDevices')
const cfgPath = document.getElementById('cfgPath')
const cfgFile = document.getElementById('cfgFile')
const cfgChip = document.getElementById('cfgChip')
const devicesPanel = document.getElementById('devicesPanel')
const envPanel = document.getElementById('envPanel')
const configSummary = document.getElementById('configSummary')
const chipPanel = document.getElementById('chipPanel')
const burnPort = document.getElementById('burnPort')
const burnChip = document.getElementById('burnChip')
const btnDetect = document.getElementById('btnDetect')
const btnBurn = document.getElementById('btnBurn')
const aiPrompt = document.getElementById('aiPrompt')
const aiChip = document.getElementById('aiChip')
const btnAiGen = document.getElementById('btnAiGen')
const btnPipeline = document.getElementById('btnPipeline')

let timerStart = null
let timerInterval = null

function startTimer() {
    timerStart = Date.now()
    timerInterval = setInterval(() => {
        const elapsed = Math.floor((Date.now() - timerStart) / 1000)
        const m = Math.floor(elapsed / 60)
        const s = elapsed % 60
        timerEl.textContent = `${m}:${s.toString().padStart(2,'0')}`
    }, 200)
}

function stopTimer() {
    clearInterval(timerInterval)
    timerInterval = null
}

function appendLine(text, level) {
    if (term.querySelector('.empty-state')) term.innerHTML = ''
    const div = document.createElement('div')
    div.className = 'line' + (level ? ' ' + level : '')
    div.textContent = text
    term.appendChild(div)
    term.scrollTop = term.scrollHeight
}

function setStatus(status, text) {
    statusDot.className = 'status-dot ' + status
    statusText.textContent = text || ''
}

function setButtons(running) {
    btnBuild.disabled = running
    btnFlashKeil.disabled = running
    btnCancel.disabled = !running
    btnDetect.disabled = running
    btnBurn.disabled = running
    btnAiGen.disabled = running
    btnPipeline.disabled = running
}

async function startJob(mode) {
    try {
        const resp = await fetch('/api/' + mode, { method: 'POST' })
        if (!resp.ok) {
            const err = await resp.json()
            alert(err.error || resp.statusText)
            return
        }
        setButtons(true)
        startTimer()
        setStatus('running', mode === 'flash-keil' ? 'Keil Flash 命令执行中...' : '编译中...')
    } catch(e) {
        alert('连接服务器失败: ' + e.message)
    }
}

async function cancelJob() {
    await fetch('/api/cancel', { method: 'POST' })
}

async function checkEnv() {
    try {
        const resp = await fetch('/api/env')
        const data = await resp.json()
        envPanel.innerHTML = ''
        const checks = [
            ['Node.js', data.node],
            ['PowerShell', data.powershell],
            ['UV4.exe', data.uv4],
            ['Project', data.project],
            ['Python', data.python],
            ['stcgal', data.stcgal],
            ['opencode', data.opencode],
        ]
        for (const [name, status] of checks) {
            const item = document.createElement('span')
            item.className = 'env-item ' + (status === true ? 'pass' : 'fail')
            item.textContent = (status ? '\u2713 ' : '\u2717 ') + name
            envPanel.appendChild(item)
        }
        if (data.warnings && data.warnings.length) {
            data.warnings.forEach(w => appendLine('[WARN] ' + w, 'warn'))
        }
    } catch(e) {
        envPanel.innerHTML = '<span class="env-item fail">检测失败</span>'
    }
}

async function scanDevices() {
    try {
        const resp = await fetch('/api/devices')
        const devices = await resp.json()
        devicesPanel.innerHTML = ''
        burnPort.innerHTML = '<option value="">-- 选择端口 --</option>'
        if (!devices.length) {
            devicesPanel.innerHTML = '<div class="empty-hint">未检测到 USB-TTL 设备</div>'
            return
        }
        for (const d of devices) {
            const div = document.createElement('div')
            div.className = 'device-item'
            div.innerHTML = `<span>${d.description || d.adapter}</span>
                <span><span class="port-tag">${d.port}</span>
                <span class="chip-tag">${d.adapter}</span></span>`
            devicesPanel.appendChild(div)
            if (d.port) {
                const opt = document.createElement('option')
                opt.value = d.port
                opt.textContent = `${d.port} - ${d.adapter}`
                burnPort.appendChild(opt)
            }
        }
    } catch(e) {
        devicesPanel.innerHTML = '<div class="empty-hint">设备扫描失败</div>'
    }
}

async function detectChip() {
    const port = burnPort.value
    if (!port) { alert('请先选择端口'); return }
    setButtons(true)
    startTimer()
    setStatus('running', '检测芯片...')
    try {
        const resp = await fetch('/api/chip/detect', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ port })
        })
        const data = await resp.json()
        if (data.chip && data.chip !== 'unknown') {
            chipPanel.innerHTML = `<div class="chip-info">
                <span class="chip-label">芯片</span><span class="chip-value">${data.chip}</span>
                <span class="chip-label">协议</span><span class="chip-value">${data.protocol || 'auto'}</span>
            </div>`
            const foundChip = Array.from(burnChip.options).find(o => data.chip.toLowerCase().includes(o.value.toLowerCase()))
            if (foundChip) burnChip.value = foundChip.value
        } else {
            chipPanel.innerHTML = '<div class="empty-hint">未识别芯片</div>'
        }
    } catch(e) {
        appendLine('[ERROR] ' + e.message, 'error')
    }
    setButtons(false)
    stopTimer()
}

async function startBurn() {
    const port = burnPort.value
    if (!port) { alert('请先选择端口'); return }
    const chip = burnChip.value || 'auto'
    let hex = ''
    try {
        const resp = await fetch('/api/config')
        const cfg = await resp.json()
        const hexPath = (cfg.outputDir || 'out') + '/' + (cfg.projectFile || 'project.uvproj').replace('.uvproj', '.hex')
        hex = (cfg.projectDir || '') + '/' + hexPath
    } catch(e) {}
    if (!hex) { alert('无法确定 HEX 文件路径'); return }
    setButtons(true)
    startTimer()
    setStatus('running', 'STC 烧录中...')
    try {
        const resp = await fetch('/api/burn', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ port, hex, chip })
        })
        if (resp.status === 409) {
            const err = await resp.json()
            alert(err.error)
            setButtons(false)
            stopTimer()
            return
        }
    } catch(e) {
        appendLine('[ERROR] ' + e.message, 'error')
        setButtons(false)
        stopTimer()
    }
}

async function loadConfig() {
    const resp = await fetch('/api/config')
    const cfg = await resp.json()
    cfgPath.value = cfg.projectDir || ''
    cfgFile.value = cfg.projectFile || 'project.uvproj'
    cfgChip.value = cfg.defaultChip || 'stc89c52rc'
    if (configSummary) {
        configSummary.innerHTML = `
            <span class="cfg-item">UV4: <span>${cfg.uv4 || '-'}</span></span>
            <span class="cfg-item">项目: <span>${cfg.projectFull || '-'}</span></span>
            <span class="cfg-item">芯片: <span>${cfg.defaultChip || '-'}</span></span>
            <span class="cfg-item">模式: <span>${cfg.aiMode || '-'}</span></span>`
    }
    checkEnv()
}

async function saveConfig() {
    await fetch('/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            projectPath: cfgPath.value,
            projectFile: cfgFile.value,
            defaultChip: cfgChip.value,
        })
    })
    alert('配置已保存')
    loadConfig()
}

window.startBuild = () => startJob('build')
window.startFlashKeil = () => startJob('flash-keil')
window.cancelBuild = cancelJob
window.saveConfig = saveConfig
window.checkEnv = checkEnv
window.scanDevices = scanDevices
window.detectChip = detectChip
window.startBurn = startBurn

async function startAiGen() {
    const prompt = aiPrompt.value.trim()
    if (!prompt) { alert('请输入提示词'); return }
    const chip = aiChip.value || cfgChip.value || 'stc89c52rc'
    setButtons(true)
    startTimer()
    setStatus('running', 'AI 生成代码中...')
    try {
        const resp = await fetch('/api/ai/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ prompt, chip })
        })
        if (resp.status === 409) {
            const err = await resp.json()
            alert(err.error)
            setButtons(false)
            stopTimer()
            return
        }
        if (resp.status === 403) {
            const err = await resp.json()
            alert(err.error)
            setButtons(false)
            stopTimer()
            return
        }
        if (!resp.ok) {
            const err = await resp.json()
            alert(err.error)
            setButtons(false)
            stopTimer()
            return
        }
    } catch(e) {
        appendLine('[ERROR] ' + e.message, 'error')
        setButtons(false)
        stopTimer()
    }
}
window.startAiGen = startAiGen

async function startPipeline() {
    setButtons(true)
    startTimer()
    setStatus('running', 'AI 流水线启动...')
    try {
        const resp = await fetch('/api/pipeline', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ flash: false })
        })
        if (!resp.ok) {
            const err = await resp.json()
            alert(err.error)
            setButtons(false)
            stopTimer()
        }
    } catch(e) {
        appendLine('[ERROR] ' + e.message, 'error')
        setButtons(false)
        stopTimer()
    }
}
window.startPipeline = startPipeline

const es = new EventSource('/api/stream')
es.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data)
    switch(msg.type) {
        case 'clear':
            term.innerHTML = ''
            break
        case 'log':
            appendLine(msg.line, msg.level)
            break
        case 'status':
            setStatus(msg.status, msg.text)
            break
        case 'done':
            setButtons(false)
            stopTimer()
            break
    }
})

es.addEventListener('open', () => {})
es.addEventListener('error', () => {})

loadConfig()
})()
