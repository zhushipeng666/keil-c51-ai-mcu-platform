const { test, describe } = require('node:test')
const assert = require('node:assert/strict')

describe('burn.py', () => {
    test('burn.py script exists', () => {
        const fs = require('fs')
        const path = require('path')
        const burnPy = path.join(__dirname, '..', 'tools', 'burn.py')
        assert.ok(fs.existsSync(burnPy))
    })

    test('burn.py list-chips returns valid JSON', () => {
        const { execSync } = require('child_process')
        const path = require('path')
        const burnPy = path.join(__dirname, '..', 'tools', 'burn.py')
        let output
        try {
            output = execSync(`python "${burnPy}" list-chips`, { timeout: 5000, stdio: 'pipe', encoding: 'utf-8' })
        } catch (e) {
            assert.fail('list-chips failed: ' + e.message)
            return
        }
        const result = JSON.parse(output)
        assert.ok(result.ok)
        assert.ok(Array.isArray(result.chips))
        assert.ok(result.chips.includes('auto'))
        assert.ok(result.chips.includes('stc89c5xrc'))
    })

    test('burn.py detect fails gracefully without device', () => {
        const { execSync } = require('child_process')
        const path = require('path')
        const burnPy = path.join(__dirname, '..', 'tools', 'burn.py')
        let output
        try {
            output = execSync(`python "${burnPy}" detect --port COM99`, {
                timeout: 10000, stdio: 'pipe', encoding: 'utf-8'
            })
        } catch (e) {
            assert.ok(e.message || e.stderr, 'should have error output')
            return
        }
        const result = JSON.parse(output)
        assert.ok(typeof result.ok === 'boolean')
    })

    test('burn.py flash fails gracefully without device', () => {
        const { execSync } = require('child_process')
        const path = require('path')
        const burnPy = path.join(__dirname, '..', 'tools', 'burn.py')
        const output = execSync(`python "${burnPy}" flash --port COM99 --hex test.hex`, {
            timeout: 10000, stdio: 'pipe', encoding: 'utf-8'
        })
        const result = JSON.parse(output)
        assert.equal(result.ok, false)
        assert.ok(result.error || typeof result.exitCode === 'number')
    })
})
