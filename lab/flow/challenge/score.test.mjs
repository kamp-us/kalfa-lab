import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

test('only assertion failures without compiler crashes score as catches', t => {
  const flow = join(import.meta.dirname, '..')
  const dir = mkdtempSync(join(flow, '..', 'score-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const copy = (file, as = file) => copyFileSync(join(import.meta.dirname, file), join(dir, as))
  copy('subject.mjs', 'compile.ts')
  copy('score-controls.mjs', 'controls.mjs')
  copy('pair.mjs')
  copy('score.mjs')
  for (const file of ['builder.test.mjs', 'flow.ts', 'overnight.ts']) {
    copyFileSync(join(flow, file), join(dir, file))
  }
  for (const [variant, expected] of [
    ['original', [8, 0, 0]],
    ['refusal', [7, 1, 0]],
    ['translated', [7, 0, 1]],
    ['swallowed', [7, 0, 1]],
    ['primitive', [7, 0, 1]],
  ]) {
    const child = spawnSync(process.execPath, ['score.mjs', 'builder.test.mjs'], {
      cwd: dir, env: { ...process.env, VARIANT: variant }, encoding: 'utf8', timeout: 15000,
    })
    assert.equal(child.status, 0, child.error?.message ?? child.stderr)
    const { passed, assertions, errors } = JSON.parse(child.stdout)
    assert.deepEqual([passed, assertions, errors], expected, variant)
  }
})
