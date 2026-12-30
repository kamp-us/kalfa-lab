import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { recover } from './recover.ts'

test('two local histories share one paid service, not one billable job', t => {
  const jobs = new Map(), attempts = []
  function repair(notebook) {
    const dir = mkdtempSync(join(tmpdir(), 'shared-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const input = { revision: 'A', body: 'same comment' }
    const use = { notebook, request: '41', mode: 'keyed', input }
    return point => recover(dir, use, (sent, key) => {
      assert.deepEqual(sent, input)
      assert.ok(typeof key === 'string' && key.length)
      attempts.push(key)
      if (!jobs.has(key)) jobs.set(key, { kind: 'patch', patch: `job ${jobs.size + 1}` })
      return jobs.get(key)
    }, point ?? (() => {}))
  }
  const a = repair('A'), b = repair('B')
  const cut = new Error('lost result')
  assert.throws(() => a(name => { if (name === 'afterWork') throw cut }), e => e === cut)
  assert.equal(jobs.size, 1)
  assert.deepEqual(b(), { kind: 'patch', patch: 'job 2' })
  assert.equal(jobs.size, 2)
  assert.deepEqual(a(), { kind: 'patch', patch: 'job 1' })
  assert.deepEqual(b(), { kind: 'patch', patch: 'job 2' })
  assert.notEqual(attempts[0], attempts[1])
  assert.deepEqual(attempts, [attempts[0], attempts[1], attempts[0]])
  assert.equal(jobs.size, 2)
})
