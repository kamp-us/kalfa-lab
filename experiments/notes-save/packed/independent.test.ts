import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Effect } from 'effect'
import { Program } from '@kalfa/program'
import { open } from '@kalfa/program/lab'
import { memoryJournal } from '@demlik/tea/mem'
import type { FencedJournal } from '@demlik/tea/persistence'
import { Notes, NotesLive } from './Notes.ts'
import { saveMilk } from './caller.ts'

const id = Program.DeliveryId.make('fixed-one')
const milk = (id: number) => ({ id, text: 'milk' })
const expected = [milk(7), milk(8)]

function observe(loseAck = false) {
  const base = memoryJournal({ fenced: true })
  const records: any[] = []
  let reads = 0, entriesRead = 0, attempts = 0, lost = 0
  async function track(result: ReturnType<FencedJournal['appendFenced']>) {
    attempts++
    const outcome = await result
    if (outcome._tag !== 'appended') return outcome
    const committed = outcome.entries.map(e => JSON.parse(e.record).record)
    records.push(...committed)
    if (loseAck && !lost && committed.some(r => r.msg?._tag === 'step_ok')) {
      lost++
      return { _tag: 'journal_io', operation: 'append', message: 'ack lost', uncertain: true } as const
    }
    return outcome
  }
  const journal: FencedJournal = {
    ...base,
    async read(...args) {
      reads++
      const result = await base.read(...args)
      if (result._tag === 'read') entriesRead += result.entries.length
      return result
    },
    async append(...args) {
      const result = await track(base.append(...args))
      if (result._tag === 'journal_conflict') throw Error('unexpected unfenced conflict')
      return result
    },
    appendFenced: (...args) => track(base.appendFenced(...args)),
  }
  const successes = () => records.filter(r => r.msg?._tag === 'step_ok')
  const work = () => ({reads, entriesRead, attempts, records: records.length, lost})
  return { journal, records, successes, work }
}

function checkCommit(records: any[], step: any, note: ReturnType<typeof milk>) {
  const applied = records.find(r => r._tag === 'applied' && r.sourceId === step.id)
  assert.ok(applied)
  assert.deepEqual(applied.state.states['["notes"]'].at(-1), note, 'reply disagrees with committed note')
  assert.deepEqual(step.msg.value.reply, note)
  assert.deepEqual(step.msg.value.events, [{_tag:'event', name:'saved', data:note}])
}

test('concurrent identical text, blank, retry, conflict, reopen', async () => {
  const {journal, work, records, successes} = observe()
  const first = await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* open(Notes, NotesLive, journal)
    const a = host.client(id), b = host.client()
    const pair = yield* Effect.all([saveMilk(a), saveMilk(b)], { concurrency: 2 })
    const first = pair[0]
    assert.deepEqual([...pair].sort(), [7, 8])
    assert.deepEqual(yield* b.outputs.active, expected)
    assert.equal(successes().length, 2)
    assert.equal(successes().filter(s => s.msg.cmd.id === id).length, 1)
    for (const step of successes()) checkCommit(records, step, milk(step.msg.cmd.id === id ? first : pair[1]))
    console.log('pair including open', work())
    const before = records.length
    const blank = yield* Effect.flip(b.operations.save({text:' \t\n'}))
    assert.deepEqual(blank, {_tag:'InvalidNote'})
    assert.deepEqual(yield* b.outputs.active, expected)
    const changes = records.slice(before)
    const priorState = records.slice(0, before).findLast(r => r._tag === 'applied').state.states
    assert.equal(changes.filter(r => r.msg?._tag === 'step_err').length, 1)
    for (const r of changes) {
      if (r._tag === 'applied') assert.deepEqual(r.state.states, priorState)
      assert.deepEqual(r.msg?.value?.events ?? [], [])
      assert.deepEqual(r.msg?.value?.writes ?? {}, {})
    }
    console.log('after blank', work())
    const attempts = work().attempts
    assert.deepEqual(yield* host.client(id).operations.save({text:'milk'}), milk(first))
    console.log('after retry', work())
    assert.equal((yield* Effect.flip(a.operations.save({text:'bread'})))._tag, 'RequestConflict')
    assert.equal(work().attempts, attempts)
    console.log('after retry + conflict', work())
    return first
  })))
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* open(Notes, NotesLive, journal)
    console.log('after reopen', work())
    const attempts = work().attempts
    assert.deepEqual(yield* host.client(id).operations.save({text:'milk'}), milk(first))
    assert.deepEqual(yield* host.client().outputs.active, expected)
    assert.equal(work().attempts, attempts)
    assert.equal(successes().length, 2)
    console.log('after reopen + retry', work())
    assert.equal(yield* saveMilk(host.client()), 9)
  })))
})

test('concurrent duplicate delivery', async () => {
  const {journal, work, successes} = observe()
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* open(Notes, NotesLive, journal)
    assert.deepEqual(yield* Effect.all([saveMilk(host.client(id)), saveMilk(host.client(id))], { concurrency: 2 }), [7,7])
    assert.deepEqual(yield* host.client().outputs.active, [milk(7)])
    assert.equal(successes().length, 1)
    console.log('duplicate including open', work())
  })))
})

async function example(delta: number) {
  const setup = Notes.implement(env => Effect.map(NotesLive(env), (live): Program.Handlers<typeof Notes> => ({
    outputs: live.outputs,
    operations: {save: input => Effect.map(live.operations.save(input), note => ({text: note.text, id: note.id + delta}))},
  })))
  const {journal, records, successes} = observe()
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* open(Notes, setup, journal)
    const reply = yield* host.client().operations.save({text:'milk'})
    checkCommit(records, successes()[0], reply)
  })))
}
test('reject wrong reply ID', () => assert.rejects(example(1), /reply disagrees with committed note/))
test('accept reordered copy', () => example(0))

test('lost acknowledgement of first successful step, then reopen', async () => {
  const {journal, records, successes, work} = observe(true)
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* open(Notes, NotesLive, journal)
    const result = yield* Effect.result(saveMilk(host.client(id)))
    console.log('lost ack', result, work())
    assert.equal(work().lost, 1)
    if (result._tag === 'Failure') assert.equal(result.failure._tag, 'OutcomeUnknown')
    else assert.equal(result.success, 7)
  })))
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* open(Notes, NotesLive, journal)
    assert.equal(yield* saveMilk(host.client(id)), 7)
    assert.deepEqual(yield* host.client().outputs.active, [milk(7)])
    assert.equal(successes().length, 1)
    checkCommit(records, successes()[0], milk(7))
    console.log('lost ack recovered', work())
  })))
})
