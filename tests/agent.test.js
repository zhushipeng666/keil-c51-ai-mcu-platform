const { test, describe } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

const { getChipTemplate, buildPrompt, getChipInfo, snapshotProject, computeDiff, createGenerateTask } = require('../agent/generate')
const { createRepairTask } = require('../agent/repair')

describe('agent/generate', () => {
    test('getChipTemplate returns null for unknown chip', () => {
        const template = getChipTemplate('nonexistent')
        assert.ok(template === null || typeof template === 'string')
    })

    test('getChipInfo returns defaults for unknown chip', () => {
        const info = getChipInfo('nonexistent')
        assert.ok(info.desc)
        assert.ok(info.flash > 0)
        assert.ok(info.ram > 0)
    })

    test('getChipInfo returns stc8h details', () => {
        const info = getChipInfo('stc8h')
        assert.equal(info.desc.includes('STC8H'), true)
        assert.equal(info.flash, 65536)
        assert.equal(info.ram, 8192)
    })

    test('buildPrompt contains key elements', () => {
        const p = buildPrompt('blink LED on P1', 'stc8h', '/tmp/proj', ['main.c'])
        assert.ok(p.includes('blink LED on P1'))
        assert.ok(p.includes('stc8h'))
        assert.ok(p.includes('main.c'))
        assert.ok(p.includes('Keil C51'))
        assert.ok(p.includes('8051'))
    })

    test('buildPrompt forbids AI from running build or flash commands', () => {
        const p = buildPrompt('blink LED on P1', 'stc8h', '/tmp/proj', ['main.c'])
        assert.ok(p.includes('Do NOT run'))
        assert.ok(p.includes('build'))
        assert.ok(p.includes('flash'))
        assert.ok(p.includes('shell'))
    })

    test('buildRepairPrompt forbids AI from running verification commands', () => {
        const p = createRepairTask('main.c(1): error C100: test', '/tmp/proj', ['main.c'], 3, 1).prompt
        assert.ok(p.includes('Do NOT run'))
        assert.ok(p.includes('build'))
        assert.ok(p.includes('flash'))
        assert.ok(p.includes('shell'))
    })

    test('snapshotProject creates directory and manifest', () => {
        const tmpDir = path.join(require('os').tmpdir(), 'kctest-' + Date.now())
        const snapDir = path.join(tmpDir, 'snaps')
        fs.mkdirSync(tmpDir, { recursive: true })
        fs.writeFileSync(path.join(tmpDir, 'main.c'), '#include <reg51.h>\nvoid main(){}')
        fs.writeFileSync(path.join(tmpDir, 'test.txt'), 'not C source')
        const snap = snapshotProject(tmpDir, snapDir)
        assert.ok(fs.existsSync(snap.snapPath))
        assert.ok(fs.existsSync(path.join(snap.snapPath, 'manifest.json')))
        assert.ok(snap.files.includes('main.c'))
        const manifest = JSON.parse(fs.readFileSync(path.join(snap.snapPath, 'manifest.json'), 'utf-8'))
        assert.ok(manifest.timestamp)
        assert.equal(manifest.projectDir, tmpDir)
        fs.rmSync(tmpDir, { recursive: true, force: true })
    })

    test('computeDiff detects created and unchanged files', () => {
        const tmpDir = path.join(require('os').tmpdir(), 'kctest2-' + Date.now())
        const snapDir = path.join(tmpDir, 'snaps')
        fs.mkdirSync(tmpDir, { recursive: true })
        fs.writeFileSync(path.join(tmpDir, 'main.c'), 'void main(){}')
        const snap = snapshotProject(tmpDir, snapDir)
        fs.writeFileSync(path.join(tmpDir, 'new.c'), 'void test(){}')
        const diff = computeDiff(tmpDir, snap.snapPath)
        const created = diff.find(d => d.file === 'new.c')
        assert.equal(created.status, 'created')
        assert.ok(created.linesChanged > 0)
        const mainFile = diff.find(d => d.file === 'main.c')
        assert.ok(!mainFile || mainFile.status === 'unchanged')
        fs.rmSync(tmpDir, { recursive: true, force: true })
    })

    test('createGenerateTask writes task file', () => {
        const tmpDir = path.join(require('os').tmpdir(), 'kctest3-' + Date.now())
        fs.mkdirSync(tmpDir, { recursive: true })
        const task = createGenerateTask('test prompt', 'stc8h', '/tmp/proj', tmpDir, ['main.c'])
        assert.ok(fs.existsSync(task.taskFile))
        const content = fs.readFileSync(task.taskFile, 'utf-8')
        assert.ok(content.includes('test prompt'))
        fs.rmSync(tmpDir, { recursive: true, force: true })
    })

    test('createGenerateTask passes full prompt through attached file', () => {
        const tmpDir = path.join(require('os').tmpdir(), 'kctest4-' + Date.now())
        fs.mkdirSync(tmpDir, { recursive: true })
        const task = createGenerateTask('blink led', 'stc8h', '/tmp/proj', tmpDir, ['main.c'])
        assert.ok(task.args.includes('--file'))
        assert.ok(task.args.includes(task.taskFile))
        assert.equal(task.args.includes(task.prompt), false)
        fs.rmSync(tmpDir, { recursive: true, force: true })
    })

    test('createGenerateTask places message before --file', () => {
        const tmpDir = path.join(require('os').tmpdir(), 'kctest5-' + Date.now())
        fs.mkdirSync(tmpDir, { recursive: true })
        const task = createGenerateTask('blink led', 'stc8h', '/tmp/proj', tmpDir, ['main.c'])
        const fileIndex = task.args.indexOf('--file')
        const messageIndex = task.args.findIndex(arg => arg.includes('attached task file'))
        assert.ok(messageIndex > -1)
        assert.ok(messageIndex < fileIndex)
        assert.ok(task.args[messageIndex].includes('Do not run build'))
        fs.rmSync(tmpDir, { recursive: true, force: true })
    })

    test('createRepairTask places message before --file', () => {
        const task = createRepairTask('main.c(1): error C100: test', '/tmp/proj', ['main.c'], 3, 1)
        const fileIndex = task.args.indexOf('--file')
        const messageIndex = task.args.findIndex(arg => arg.includes('attached repair task'))
        assert.ok(messageIndex > -1)
        assert.ok(messageIndex < fileIndex)
        fs.rmSync(task.taskFile, { force: true })
    })
})
