import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { Effect } from 'effect'
import { memoryJournal } from '@kampus/tea/mem'
import { fileJournal } from '@kampus/tea/node'
import { open } from '@kalfa/program/lab'
import { History, using } from './history.ts'
import { matchesReceipt, announcedOnce, onSave, saved } from './Save.laws.ts'
import { project } from './facts.mjs'

function run(dir, id, expected, ...options) {
  const child = spawnSync(process.execPath, [fileURLToPath(new URL('save.ts', import.meta.url)), id, ...options],
    { cwd: dir, encoding: 'utf8', timeout: 15000 })
  assert.equal(child.status, expected, child.error?.message ?? child.stderr)
}

// Skip the initializer and all private state. Keep the separate caller receipts out of History.
const read = async dir => {
  const result = await fileJournal(join(dir, 'book'), { fenced: true }).read('["Notes","log"]', 0)
  assert.equal(result._tag, 'read')
  return result.entries
}

function swap(entries, keys) {
  const rows = entries.map(e => JSON.parse(e.record))
  const [a, b] = rows.filter(r => r.record.msg?._tag === 'step_ok').map(r => r.record.msg.value)
  for (const key of keys) [a[key], b[key]] = [b[key], a[key]]
  return rows.map(row => ({ record: JSON.stringify(row) }))
}

// Judge by request, never by reply order. Even a whole omitted call has a caller waiting for evidence.
function verdicts(report, receipts, law) {
  return receipts.map(r => law(r, report.calls?.find(c => c.id === r.id)))
}

test('the live check catches rice delivered for a milk request even when reply and event agree', t => {
  const dir = mkdtempSync(join(tmpdir(), 'wrong-input-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  run(dir, '007', 0, 'misroute')
})

test('inspect two old Saves after an exit and retry, without running Notes again', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'two-saves-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  run(dir, '007', 17)
  run(dir, '7', 0)
  const file = name => readFileSync(join(dir, name), 'utf8')
  const records = file('receipts').trim().split('\n').map(s => JSON.parse(s))
  const receipts = records.map(r => r.receipt)
  const target = records[0].notebook
  assert.equal(records[1].notebook, target)
  assert.deepEqual(receipts.map(r => [r.id, r.reply.id]), [['007', 7], ['7', 8]])
  assert.equal(file('entries'), 'save\nsave\n')
  const original = await read(dir)

  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    // The first read is directly from disk. Further reads inject faults into copies only.
    let load = () => read(dir).then(project)
    const observer = yield* open(History, using(target, Effect.promise(() => load())), memoryJournal({ fenced: true }))
    const current = observer.client().outputs.current
    const originalReport = yield* current
    assert.equal(originalReport.kind, 'found')
    assert.deepEqual(originalReport.calls, receipts.map(r => ({ ...r, events: [{ name: 'saved', data: r.reply }] })))
    assert.deepEqual(verdicts(originalReport, receipts, saved), ['pass', 'pass'])
    assert.deepEqual(verdicts(originalReport, [...receipts].reverse(), saved), ['pass', 'pass'])
    // Keep the evidence fixed and change only the target, including on the first read.
    const other = yield* open(History, using('another', Effect.promise(() => load())), memoryJournal({ fenced: true }))
    assert.deepEqual(yield* other.client().outputs.current, { kind: 'unknown' })

    for (const [keys, byReceipt, byEvent] of [
      [['reply'], 'fail', 'fail'],
      [['events'], 'pass', 'fail'],
      [['reply', 'events'], 'fail', 'pass'],
    ]) {
      const changed = swap(original, keys)
      load = async () => project(changed)
      const report = yield* current
      // This weaker check also sees the right two answers in all three broken histories.
      assert.deepEqual(report.calls.map(c => c.reply.id).sort(), [7, 8])
      for (const [law, expected] of [[onSave(matchesReceipt), byReceipt], [onSave(announcedOnce), byEvent], [saved, 'fail']]) {
        assert.deepEqual(verdicts(report, receipts, law), [expected, expected], keys.join('+'))
      }
    }

    const facts = project(original)
    // Complete but contradictory evidence must reach the law, not disappear as unknown.
    for (const change of [
      { reply: null }, { input: { text: 'rice' } }, { input: null }, { operation: 'search' },
      { input: { text: 'milk', extra: false } },
    ]) {
      const altered = structuredClone(facts)
      for (const row of altered.rows) {
        if (row.call?.id !== '007') continue
        if ('reply' in change) {
          if (row.kind === 'answer') row.reply = change.reply
        } else Object.assign(row.call, change)
      }
      load = async () => altered
      const report = yield* current
      assert.deepEqual(verdicts(report, receipts, saved), ['fail', 'pass'], JSON.stringify(change))
    }
    // Removing an entire group leaves a valid history. Only the caller knows one is missing.
    const second = { ...facts, rows: facts.rows.slice(4) }
    load = async () => second
    assert.deepEqual(verdicts(yield* current, receipts, saved), ['inconclusive', 'pass'])

    // A matching note number isn't a matching note. Keep the ID and change just the text.
    const edited = structuredClone(facts)
    const answer = edited.rows.find(row => row.kind === 'answer')
    answer.reply.text = 'water'
    load = async () => edited
    for (const alsoEvent of [false, true]) {
      if (alsoEvent) answer.events[0].data.text = 'water'
      const observed = yield* current
      assert.deepEqual(verdicts(observed, receipts, onSave(announcedOnce)), [alsoEvent ? 'pass' : 'fail', 'pass'])
      assert.deepEqual(verdicts(observed, receipts, onSave(matchesReceipt)), ['fail', 'pass'])
      assert.deepEqual(verdicts(observed, receipts, saved), ['fail', 'pass'])
    }

    // An empty event list is evidence too. It must not inherit a neighbor's events.
    for (const index of [0, 1]) {
      const changed = structuredClone(facts)
      const answer = changed.rows.filter(row => row.kind === 'answer')[index]
      const expected = ['pass', 'pass']
      expected[index] = 'fail'
      for (const events of [[], [...answer.events, ...answer.events]]) {
        answer.events = events
        load = async () => changed
        const report = yield* current
        assert.deepEqual(report.calls[index].events, events)
        assert.deepEqual(verdicts(report, receipts, saved), expected)
        assert.deepEqual(verdicts(report, receipts, onSave(matchesReceipt)), ['pass', 'pass'])
      }
    }
    const partial = { ...facts, rows: facts.rows.filter(row => row.kind !== 'applied') }
    for (const bad of [undefined, { ...facts, notebook: 'replacement' }, partial]) {
      load = async () => bad
      const report = yield* current
      assert.deepEqual(report, { kind: 'unknown' })
      assert.deepEqual(verdicts(report, receipts, saved), ['inconclusive', 'inconclusive'])
    }
    load = async () => ({ ...facts, rows: [] })
    const empty = yield* current
    assert.deepEqual(empty, { kind: 'found', calls: [] })
    assert.deepEqual(verdicts(empty, receipts, saved), ['inconclusive', 'inconclusive'])
    load = () => read(dir).then(project)
    assert.deepEqual(yield* current, originalReport)
  })))
  assert.equal(file('entries'), 'save\nsave\n')
  assert.deepEqual(await read(dir), original)
})
