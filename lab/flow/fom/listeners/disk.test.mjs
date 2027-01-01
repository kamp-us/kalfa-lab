import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileJournal } from '@kampus/tea/node'
import { project } from '../../../history/facts.mjs'
import { outcomes } from '../../../history/history.ts'

const note = id => ({ id, text: id < 9 ? 'Bar 33: the kick disappears.' : `Mix ${id}: check bar 35.` })
const save = id => ['save', `take-${id}`, note(id).text]
const connect = (flow, author) => ['connect', flow, author]
const hear = (flow, cut) => ['catchUp', flow, cut]
const stop = flow => ['stop', flow]

function room(t) {
  const root = mkdtempSync(join(tmpdir(), 'listeners-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const step = (code, ...actions) => {
    const child = spawnSync(process.execPath, ['room.mjs', root, JSON.stringify(actions)], {
      cwd: import.meta.dirname, encoding: 'utf8', timeout: 15000,
    })
    if (child.error) throw child.error
    if (child.status !== code) throw new Error(`unexpected exit ${child.status}: ${child.stderr}`)
  }
  const trace = kind => readFileSync(join(root, 'trace'), 'utf8').trim().split('\n')
    .map(line => JSON.parse(line)).filter(row => row[0] === kind).map(row => row.slice(1))
  const journal = async name => {
    const log = await fileJournal(join(root, name), { fenced: true }).read(JSON.stringify([name, 'log']), 0)
    assert.equal(log._tag, 'read')
    const facts = project(log.entries)
    const report = outcomes(facts.notebook, facts)
    assert.equal(report.kind, 'found')
    return report
  }
  return { step, trace, journal }
}

for (const other of ['Scout', 'Noor']) test(`Ada and ${other}: one shared connection, two independent runs`, async t => {
  const { step, trace, journal } = room(t)
  const first = other === 'Scout' ? 'Ada' : other, second = other === 'Scout' ? other : 'Ada'
  const a = 'shared', b = 'independent'
  const expected = [[a, 7], [a, 8], [a, 9], [b, 9], [b, 10], [a, 11], [b, 11]]
  const verify = async (n, recovered) => {
    const sent = trace('send'), actual = await journal('Inbox')
    assert.deepEqual(sent.map(([flow, r]) => [flow, r.input]), expected.slice(0, n).map(([f, i]) => [f, note(i)]))
    assert.deepEqual(trace('lookup'), recovered ? [sent[2]] : [])
    assert.equal(new Set(sent.map(([, r]) => r.id)).size, n, 'each new request needs its own identity')
    assert.deepEqual(trace('entered'), expected.slice(0, n).map(([, i]) => [note(i)]))
    assert.deepEqual(actual.calls, sent.map(([, { id, target, notebook, input }]) => {
      assert.equal(notebook, actual.notebook)
      assert.deepEqual(target, ['can', 'notify'])
      return { id, operation: 'notify', input, outcome: { kind: 'success', reply: input.id,
        events: [{ name: 'received', data: input }] } }
    }))
    return actual
  }

  step(0, connect(a, first), save(7), ['archive', 'edit', 7], save(8))
  // Neither starting B nor repeating A may change what A missed while offline.
  step(37, connect(b, second), connect(a, second), save(9), hear(a, 9))
  await verify(3, false)
  const [[original], [independent]] = trace('connected')
  assert.deepEqual([original.author, original.since, independent.since], [first, 0, 3])
  assert.notEqual(original.id, independent.id)
  assert.deepEqual(trace('present'), [[original]])
  // B can finish while A still lacks its answer. The same #9 belongs to both.
  step(0, connect(a, second), hear(b))
  assert.deepEqual(trace('present'), [[original], [original]])
  const before = await verify(4, false)
  for (let i = 0; i < 2; i++) {
    step(0, hear(a), hear(b))
    assert.deepEqual(await verify(4, true), before)
  }
  step(0, stop(a), save(10), hear(a), hear(b))
  await verify(5, true)
  step(0, connect(a, second), hear(a), save(11), hear(a), hear(b))
  const [fresh] = trace('connected').at(-1)
  assert.notEqual(fresh.id, original.id)
  assert.deepEqual([fresh.since, fresh.author], [5, second])
  await verify(7, true)
  step(0, hear(b), hear(a))
  await verify(7, true)
  const source = await journal('Notes')
  assert.deepEqual(source.calls.flatMap(c => c.outcome.events), [7, null, 8, 9, 10, 11].map(id =>
    id === null ? { name: 'archived', data: { id: 7 } } : { name: 'saved', data: note(id) }))
})

test('a refused send, an independent success, then a lost retry answer', async t => {
  const { step, trace, journal } = room(t)
  step(0, connect('a', 'Ada'), connect('b', 'Ada'), save(7), hear('a', 'reject'))
  const [[, original]] = trace('send')
  assert.deepEqual((await journal('Inbox')).calls, [])
  step(0, hear('b'))
  const [[, first], [, other]] = trace('send')
  assert.deepEqual(first, original)
  assert.notEqual(other.id, original.id)
  assert.deepEqual((await journal('Inbox')).calls.map(c => c.id), [other.id])
  step(37, hear('a', 7))
  const sent = [['a', original], ['b', other], ['a', original]]
  assert.deepEqual(trace('send'), sent)
  assert.deepEqual(trace('lookup'), [])
  for (let i = 0; i < 2; i++) {
    step(0, hear('b'), hear('a'))
    assert.deepEqual(trace('send'), sent)
    assert.deepEqual(trace('lookup'), [['a', original]])
    assert.deepEqual(trace('entered'), [[note(7)], [note(7)]])
    const inbox = await journal('Inbox')
    assert.deepEqual(inbox.calls, [other, original].map(({ id }) => ({
      id, operation: 'notify', input: note(7), outcome: {
        kind: 'success', reply: 7, events: [{ name: 'received', data: note(7) }],
      },
    })))
  }
})
