const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')
const { test, describe } = require('node:test')
const assert = require('node:assert/strict')

const ROOT = path.join(__dirname, '..')
const CLEAN_PS1 = path.join(ROOT, 'scripts', 'clean.ps1')

describe('clean.ps1', () => {
    test('script exists', () => {
        assert.ok(fs.existsSync(CLEAN_PS1))
    })

    test('default mode is dry-run and does not delete build output candidates', () => {
        const outDir = path.join(ROOT, 'demo', 'out')
        fs.mkdirSync(outDir, { recursive: true })
        const marker = path.join(outDir, 'clean-test.tmp')
        fs.writeFileSync(marker, 'temporary test file')

        try {
            const output = execFileSync('powershell', [
                '-ExecutionPolicy', 'Bypass',
                '-File', CLEAN_PS1,
                '-BuildOutputs',
            ], { cwd: ROOT, encoding: 'utf8' })

            assert.ok(output.includes('MODE:DRY_RUN'))
            assert.ok(output.includes('CANDIDATE:'))
            assert.ok(fs.existsSync(marker))
        } finally {
            if (fs.existsSync(marker)) fs.unlinkSync(marker)
        }
    })
})
