import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileJournal } from '@kampus/tea/node'
import { project } from '../../../history/facts.mjs'
import { outcomes } from '../../../history/history.ts'
import { agreesWith } from '../../../history/outcome.laws.ts'
import { saveText } from './command.mjs'

const text = 'check src/cart.ts'
const command = value => `@mine:save --text "${value}"`
const success = id => ({ kind: 'success', value: { id, text } })
const refusal = { kind: 'failure', error: { _tag: 'InvalidNote' } }
const unknown = { kind: 'unknown' }

function room(t) {
  const root = mkdtempSync(join(tmpdir(), 'original-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const act = (...args) => JSON.parse(execFileSync(process.execPath, ['room.mjs', root, ...args], {
    cwd: import.meta.dirname, encoding: 'utf8', timeout: 15000,
  }))
  const activity = kind => readFileSync(join(root, 'activity'), 'utf8').trim().split('\n')
    .map(line => JSON.parse(line)).filter(([k]) => k === kind).map(row => row.slice(1))
  async function journal(key) {
    const name = key === 'editor' ? 'Editor' : 'Notes'
    const log = await fileJournal(join(root, key), { fenced: true }).read(JSON.stringify([name, 'log']), 0)
    assert.equal(log._tag, 'read')
    const facts = project(log.entries)
    const report = outcomes(facts.notebook, facts)
    assert.equal(report.kind, 'found')
    return { entries: log.entries, report }
  }
  return {
    act, activity,
    books: () => Promise.all(['A', 'B'].map(journal)),
    marks: async () => (await journal('editor')).report.calls.map(c => [c.operation, c.input]),
  }
}

function receipt({ request, outcome }) {
  const { notebook, id, target: [, operation], input } = request
  assert.ok(['success', 'failure'].includes(outcome.kind))
  return { notebook, id, operation, input, outcome: outcome.kind === 'success'
    ? { kind: 'success', reply: outcome.value } : { kind: 'refusal', reply: outcome.error } }
}

for (const other of ['Scout', 'Noor']) for (const blank of [false, true]) {
  test(`${other} and Ada: recover a lost ${blank ? 'refusal' : 'success'} after the name moves`, async t => {
    const { act, activity, books, marks } = room(t)
    const peer = other === 'Scout' ? 'exec' : 'prompt'
    const value = blank ? ' ' : text
    const first = act('prompt', 'Ada', 'A', 'lost', command(value))
    const second = act(peer, other, 'A', 'lost', command(text))
    assert.deepEqual([first.outcome, second.outcome], [unknown, unknown])
    assert.equal(act('draft', 'a', 'A', 'lost', value), 'pending')
    const fresh = act('prompt', 'Ada', 'B', 'live', command(value))
    assert.deepEqual(fresh.outcome, blank ? refusal : success(7))
    assert.equal(act('draft', 'b', 'B', 'live', text), 'done')
    const before = await books(), [a, b] = before.map(x => x.report)
    assert.notEqual(a.notebook, b.notebook)
    const sends = activity('send').filter(([key]) => key !== 'editor')
    assert.deepEqual(sends.map(([key]) => key), ['A', 'A', 'A', 'B', 'B'])
    const script = sends[2][1]
    assert.equal(new Set(sends.map(([, r]) => r.id)).size, 5)
    assert.deepEqual(a.calls.map(c => c.id), [first.request.id, second.request.id, script.id])
    assert.deepEqual(b.calls.map(c => c.id), [fresh.request.id, sends[4][1].id])
    assert.deepEqual(a.calls.map(c => c.outcome.reply), blank
      ? [refusal.error, success(7).value, refusal.error]
      : [success(7).value, success(8).value, success(9).value])
    assert.deepEqual(b.calls.map(c => c.outcome.reply), blank
      ? [refusal.error, success(7).value] : [success(7).value, success(8).value])
    assert.equal(agreesWith(receipt(fresh), b), 'pass')
    const expected = [['markSaved', { draftId: 'draft-b', noteId: blank ? 7 : 8 }]]
    const checks = [], lookups = []
    async function unchanged() {
      assert.deepEqual(activity('check'), checks)
      assert.deepEqual(activity('lookup'), lookups)
      assert.deepEqual(activity('send').filter(([key]) => key !== 'editor'), sends)
      assert.deepEqual(activity('send').filter(([key]) => key === 'editor').map(([, r]) => [r.target[1], r.input]), expected)
      assert.deepEqual(activity('entered'), [value, text, value, value, text].map((text, i) => [i < 3 ? 'A' : 'B', { text }]))
      assert.deepEqual(await books(), before)
      assert.deepEqual(await marks(), expected)
    }
    await unchanged()
    for (const mode of ['legacy', 'offline', 'denied']) {
      assert.deepEqual(act('resume', 'Ada', 'B', mode), [first])
      if (mode !== 'legacy') checks.push([first.request])
      await unchanged()
      assert.equal(act('restore', 'a', 'B', mode), 'pending')
      if (mode !== 'legacy') checks.push([script])
      await unchanged()
    }
    // Finish the second caller before the first. The notebook name still means B.
    for (const [who, row, answer] of [[other, second, success(blank ? 7 : 8)], ['Ada', first, blank ? refusal : success(7)]]) {
      const recovered = act('resume', who, 'B', 'live')
      assert.deepEqual(recovered, [{ request: row.request, outcome: answer }])
      const observation = receipt(recovered[0])
      assert.equal(agreesWith(observation, a), 'pass')
      assert.equal(agreesWith(JSON.parse(JSON.stringify(observation)), a), 'pass')
      assert.equal(agreesWith(observation, b), 'inconclusive')
      checks.push([row.request]); lookups.push(['A', row.request])
      await unchanged()
      assert.deepEqual(act('resume', who, 'B', 'live'), [])
      await unchanged()
    }
    assert.equal(act('restore', 'a', 'B', 'live'), 'done')
    checks.push([script]); lookups.push(['A', script])
    expected.push(blank ? ['markInvalid', { draftId: 'draft-a' }] : ['markSaved', { draftId: 'draft-a', noteId: 9 }])
    await unchanged()
    assert.equal(act('restore', 'a', 'B', 'offline'), 'done')
    await unchanged()
  })
}

test('one actor: a second identical submission settles while the first is out of reach', async t => {
  const { act, activity } = room(t)
  const first = act('exec', 'Scout', 'A', 'lost', command(text))
  const next = act('exec', 'Scout', 'B', 'lost', command(text))
  assert.notEqual(first.request.id, next.request.id)
  assert.deepEqual(act('resume', 'Scout', 'B', 'offline'), [first, { ...next, outcome: success(7) }])
  assert.deepEqual(activity('lookup'), [['B', next.request]])
  assert.deepEqual(act('resume', 'Scout', 'B', 'live'), [{ ...first, outcome: success(7) }])
  assert.deepEqual(act('resume', 'Scout', 'B', 'live'), [])
  assert.deepEqual(activity('lookup'), [['B', next.request], ['A', first.request]])
  assert.deepEqual(activity('entered').map(([key]) => key), ['A', 'B'])
})

test('an agent recovers a declared refusal between two identical Saves in one notebook', async t => {
  const { act, books, activity } = room(t)
  const submit = value => act('exec', 'Scout', 'A', 'lost', command(value))
  const pending = [submit(text), submit(' '), submit(text)]
  const before = await books()
  const calls = before[0].report.calls
  assert.deepEqual(calls.map(c => c.id), pending.map(row => row.request.id))
  assert.deepEqual(calls.map(c => c.outcome.kind), ['success', 'refusal', 'success'])
  assert.deepEqual(act('resume', 'Scout', 'B', 'offline'), pending)
  assert.deepEqual(activity('lookup'), [])
  const recovered = act('resume', 'Scout', 'B', 'live')
  assert.equal(recovered.length, 3)
  for (const row of recovered) assert.equal(agreesWith(receipt(row), before[0].report), 'pass')
  assert.deepEqual(recovered.map(row => row.request), pending.map(row => row.request))
  assert.deepEqual(recovered.map(row => row.outcome), [success(7), refusal, success(8)])
  assert.deepEqual(act('resume', 'Scout', 'B', 'live'), [])
  assert.deepEqual(activity('lookup'), pending.map(row => ['A', row.request]))
  assert.equal(activity('entered').length, 3)
  assert.equal(activity('send').length, 3)
  assert.deepEqual(await books(), before)
})

test('the direct fixture accepts one complete Save, not arbitrary commands', () => {
  for (const entry of ['prompt', 'exec']) {
    assert.equal(saveText(command(' '), entry), ' ')
    for (const bad of ['@mine :save --text "hi"', '@mine:save --text "hi', command(text) + '\n' + command(text)]) {
      assert.throws(() => saveText(bad, entry), /Expected @mine:save/)
    }
  }
})
