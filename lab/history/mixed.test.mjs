import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Effect } from 'effect'
import { memoryJournal } from '@kampus/tea/mem'
import { fileJournal } from '@kampus/tea/node'
import { open } from '@kalfa/program/lab'
import { InvalidNote, Notes, NotesLive } from '../../examples/notes/whole/Notes.ts'
import { CanRead, Load } from '../../examples/notes/whole/Theme.ts'
import { History, outcomes, using } from './history.ts'
import { project } from './facts.mjs'
import { agreesWith } from './outcome.laws.ts'

const text = 'check src/cart.ts'
const plan = [['007', text], ['blank', ' '], ['7', text], ['next', 'check tests']]
const requests = plan.map(([id, text]) => ({ id, operation: 'save', input: { text } }))
const refusal = { kind: 'refusal', reply: { _tag: 'InvalidNote' } }
function success(id, body = text) {
  const reply = { id, text: body }
  return { kind: 'success', reply, events: [{ name: 'saved', data: reply }] }
}
const answers = [success(7), refusal, success(8), success(9, 'check tests')]
const scoped = work => Effect.runPromise(Effect.scoped(Effect.gen(work)))
const summary = (notebook, n, waiting = false) => ({ kind: 'found', notebook, calls: requests.slice(0, n).map((call, i) => ({
  ...call, outcome: waiting && i === n - 1 ? { kind: 'unanswered' } : answers[i],
})) })

// Capture the real log at handler entry, not a completed call with the answer erased.
for (const lost of ['007', 'blank']) test(`lose ${lost}, finish 7, check again after reopen`, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'mixed-history-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const disk = () => fileJournal(dir, { fenced: true })
  async function read(store) {
    const log = await store.read('["Notes","log"]', 0)
    assert.equal(log._tag, 'read')
    return log.entries
  }
  const starts = [], receipts = []
  const connect = store => {
    const counted = Notes.implement(env => Effect.map(NotesLive(env), live => ({
      ...live, operations: { ...live.operations, save: Effect.fn(function* (input) {
        const rows = yield* Effect.promise(() => read(store))
        starts.push({ input: structuredClone(input), rows })
        return yield* live.operations.save(input)
      }) },
    })))
    return open(Notes, counted, store).pipe(Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => 'dark'))
  }
  let notebook
  const receive = (caller, request) => Effect.match(caller.operations.save(request.input), {
    onSuccess: reply => ({ notebook, ...request, outcome: { kind: 'success', reply } }),
    onFailure: error => {
      assert.ok(error instanceof InvalidNote)
      return { notebook, ...request, outcome: { kind: 'refusal', reply: { _tag: error._tag } } }
    },
  })
  const store = disk()
  await scoped(function* () {
    const host = yield* connect(store)
    const birth = yield* Effect.promise(() => read(store))
    notebook = JSON.parse(birth[0].record).record.state.notebook
    for (const [i, request] of requests.entries()) {
      const receipt = yield* receive(host.client(request.id), request)
      // Suppress delivery to our caller, not the journal write.
      if (request.id !== lost) receipts.push(receipt)
      const log = yield* Effect.promise(() => read(store))
      const live = outcomes(notebook, project(log))
      assert.deepEqual(live, summary(notebook, i + 1))
      const observed = receipts.find(r => r.id === request.id)
      assert.equal(agreesWith(observed, live), request.id === lost ? 'inconclusive' : 'pass')
    }
  })
  assert.deepEqual(starts.map(s => s.input), requests.map(r => r.input))
  assert.deepEqual(receipts.map(r => r.id), requests.map(r => r.id).filter(id => id !== lost))
  const before = await read(disk())
  const request = requests.find(r => r.id === lost)
  await scoped(function* () {
    const host = yield* connect(disk())
    const original = () => host.recover({ _tag: 'OutcomeUnknown', notebook, id: lost })
    const recovered = yield* receive(original(), request)
    assert.deepEqual(yield* receive(original(), request), recovered)
    receipts.push(recovered)
  })
  assert.equal(starts.length, 4)
  assert.deepEqual(await read(disk()), before)

  // With Notes closed, inspect both the captured prefixes and an independent disk read.
  await scoped(function* () {
    let entries
    const observer = yield* open(History, using(notebook, Effect.promise(async () =>
      project(entries ?? await read(disk())))), memoryJournal({ fenced: true }))
    const { current, outcomes } = observer.client().outputs
    for (const [i, start] of starts.entries()) {
      entries = start.rows
      const report = yield* outcomes
      assert.deepEqual(report, summary(notebook, i + 1, true))
      assert.deepEqual(yield* current, { kind: 'unknown' })
      for (const [j, request] of requests.entries()) {
        const receipt = receipts.find(r => r.id === request.id)
        assert.equal(agreesWith(receipt, report), j < i ? 'pass' : 'inconclusive')
        const changed = { ...receipt, input: { text: 'different' } }
        assert.equal(agreesWith(changed, report), j <= i ? 'fail' : 'inconclusive')
        assert.equal(agreesWith({ ...receipt, notebook: 'elsewhere' }, report), 'inconclusive')
      }
    }
    entries = undefined
    const final = yield* outcomes
    assert.deepEqual(final, summary(notebook, 4))
    assert.deepEqual(yield* current, { kind: 'unknown' })
    for (const receipt of receipts) assert.equal(agreesWith(receipt, final), 'pass')
    // Both good answers travel with their matching events. Only the caller can expose the swap.
    const swapped = structuredClone(final)
    const [a, , b] = swapped.calls
    ;[a.outcome, b.outcome] = [b.outcome, a.outcome]
    for (const receipt of receipts) {
      const expected = ['007', '7'].includes(receipt.id) ? 'fail' : 'pass'
      assert.equal(agreesWith(receipt, swapped), expected)
    }
    assert.deepEqual(yield* outcomes, final)
  })
  assert.equal(starts.length, 4)
  assert.deepEqual(await read(disk()), before)
})
