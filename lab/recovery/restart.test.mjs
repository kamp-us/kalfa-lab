import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileJournal } from '@kampus/tea/node'
import { observed, oneJob, sameKey } from './rules.mjs'

const comment = { id: '41', url: 'review', revision: 'A', body: 'compare all fields' }
const input = { revision: 'A', body: 'compare all fields' }
const phases = ['first', 'restart', 'again', 'last']
const cuts = ['beforeClaim', 'claimed', 'beforeWork', 'accepted', 'afterWork', 'saved']

function experiment(t, mode, behavior) {
  const dir = mkdtempSync(join(tmpdir(), 'tool-recovery-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  mkdirSync(join(dir, 'tools'))
  const read = name => !existsSync(join(dir, name)) ? [] :
    readFileSync(join(dir, name), 'utf8').trim().split('\n').map(line => JSON.parse(line))
  return async (index, cut, held = false) => {
    const phase = phases[index]
    const child = spawnSync(process.execPath, [join(import.meta.dirname, 'child.ts'), dir, mode, phase, cut, behavior],
      { encoding: 'utf8', timeout: 15000 })
    assert.equal(child.status, held ? 22 : cut === 'none' ? 0 : 21, child.error?.message ?? child.stderr)
    if (cut !== 'none') assert.deepEqual(read('points').at(-1), [phase, cut])
    const journal = fileJournal(join(dir, 'repair'), { fenced: true })
    const log = await journal.read(JSON.stringify(['Repair', 'log']), 0)
    assert.equal(log._tag, 'read')
    const messages = log.entries.map(row => JSON.parse(row.record).record.msg).filter(Boolean)
    assert.deepEqual(messages.filter(m => m._tag === 'call'), [
      { _tag: 'call', id: '41', input: comment, operation: 'propose' },
    ])
    const replies = read('replies')
    const answers = messages.filter(m => ['step_ok', 'step_err'].includes(m._tag))
    const tag = behavior === 'refuse' ? 'step_err' : 'step_ok'
    assert.deepEqual(answers.map(m => [m._tag, m.cmd.id]), replies.length ? [[tag, '41']] : [])
    const calls = read('calls'), jobs = read('jobs')
    for (const row of [...calls, ...jobs]) {
      assert.deepEqual(row.input, input)
      if (mode !== 'keyed') assert.equal(row.key, undefined)
    }
    for (const row of jobs) assert.equal(row.dollars, mode === 'repeatable' ? 0 : 20)
    return { calls, jobs, replies, held: read('held'), entered: read('entered'), requests: read('requests') }
  }
}

for (const mode of ['repeatable', 'keyed', 'manual']) {
  test(`${mode}: stop Repair at each boundary, reopen twice without resubmitting`, async t => {
    for (const cut of cuts) {
      const open = experiment(t, mode, 'patch')
      const worked = ['accepted', 'afterWork', 'saved'].includes(cut)
      const held = mode === 'manual' && !['beforeClaim', 'saved'].includes(cut)
      const readsAgain = mode === 'repeatable' && worked && cut !== 'saved'
      const patch = worked && !readsAgain ? 'patch first' : 'patch restart'
      const answer = { kind: 'success', value: { comment, patch } }
      for (const index of [0, 1, 2]) {
        const state = await open(index, index ? 'none' : cut, held && index > 0)
        const done = index && !held
        const entries = held ? index + 1 : Math.min(index + 1, 2)
        assert.deepEqual(state.entered, phases.slice(0, entries).map(p => [p, comment]))
        assert.deepEqual(state.held, held ? phases.slice(1, index + 1) : [])
        assert.deepEqual(state.replies, done ? Array(index).fill(answer) : [])
        assert.deepEqual(state.requests, [['first', 'send', '41'],
          ...phases.slice(1, done ? index + 1 : 1).map(p => [p, 'lookup', '41'])])
        const calls = worked ? ['first'] : []
        if (done && cut !== 'saved') calls.push('restart')
        assert.deepEqual(state.calls.map(c => c.phase), calls)
        assert.deepEqual(state.jobs.map(j => j.phase), mode === 'keyed' ? calls.slice(0, 1) : calls)
        if (mode === 'keyed' && calls.length) assert.ok(observed(oneJob, sameKey)(state), cut)
      }
    }
  })
}

for (const behavior of ['patch', 'refuse', 'ignore']) {
  test(`keyed: interrupted again during recovery, provider behavior: ${behavior}`, async t => {
    const open = experiment(t, 'keyed', behavior)
    const respectsKey = behavior !== 'ignore'
    const reply = behavior === 'refuse' ? { kind: 'failure', comment, reason: 'scope first' }
      : { kind: 'success', value: { comment, patch: respectsKey ? 'patch first' : 'patch again' } }
    for (const [i, cut] of ['accepted', 'afterWork', 'none', 'none'].entries()) {
      const state = await open(i, cut)
      assert.deepEqual(state.calls.map(c => c.phase), phases.slice(0, Math.min(i + 1, 3)))
      assert.deepEqual(state.entered, phases.slice(0, Math.min(i + 1, 3)).map(p => [p, comment]))
      assert.deepEqual(state.requests, [['first', 'send', '41'],
        ...phases.slice(2, i + 1).map(p => [p, 'lookup', '41'])])
      assert.equal(state.jobs.length, respectsKey ? 1 : state.calls.length)
      assert.equal(state.jobs.reduce((sum, job) => sum + job.dollars, 0), respectsKey ? 20 : 20 * state.calls.length)
      assert.ok(sameKey(state))
      assert.equal(oneJob(state), respectsKey || !i)
      assert.deepEqual(state.replies, Array(Math.max(i - 1, 0)).fill(reply))
      if (i === 3 && respectsKey) challenge(structuredClone(state))
    }
  })
}

function challenge(recording) {
  const both = observed(oneJob, sameKey)
  assert.ok(both(recording))
  const duplicate = [...recording.jobs, ...recording.jobs]
  const changed = recording.calls.map((c, i) => i === 1 ? { ...c, key: 'other' } : c)
  assert.equal(both({ ...recording, jobs: duplicate }), false)
  assert.ok(observed(sameKey)({ ...recording, jobs: duplicate }))
  assert.equal(both({ ...recording, calls: changed }), false)
  assert.ok(observed(oneJob)({ ...recording, calls: changed }))
  assert.equal(both({ jobs: duplicate, calls: changed }), false)
}
