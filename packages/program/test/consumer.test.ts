import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect, Fiber } from 'effect'
import { setImmediate } from 'node:timers/promises'
import { Program } from '@kalfa/program'
import { open, type Host } from '@kalfa/program/lab'
import { memoryJournal } from '@kampus/tea/mem'
import type { FencedJournal } from '@kampus/tea/persistence'
import { Notes, NotesLive } from './Notes.ts'
import { saveMilk } from './caller.ts'

const memory = () => memoryJournal({ fenced: true })
const milk = (id: number) => ({ id, text: 'milk' })
function session<A>(journal: FencedJournal, run: (host: Host<typeof Notes>) => Effect.Effect<A, unknown>, live = NotesLive) {
  return Effect.runPromise(Effect.scoped(Effect.flatMap(open(Notes, live, journal), run)))
}

// Inspect persisted messages, not submit attempts, snapshots containing old replies,
// or an assumption about the number of journal entries per operation.
async function audit(journal: FencedJournal) {
  const log = await journal.read('["Notes","log"]', 0)
  assert.equal(log._tag, 'read')
  const entries = log.entries.map(e => JSON.parse(e.record))
  const calls = [], answers = [], applied = new Set<string>(), checkpoints = []
  for (const { seq, record, snapshot } of entries) {
    if (snapshot) checkpoints.push(seq)
    if (record._tag === 'applied') applied.add(record.sourceId)
    if (record._tag !== 'message') continue
    if (record.msg._tag === 'call') calls.push(record.msg.id)
    if (['step_ok', 'step_err'].includes(record.msg._tag)) answers.push(record)
  }
  const committed = answers.filter(a => applied.has(a.id))
  const changes = committed.filter(a => a.msg._tag === 'step_ok').map(a => a.msg.value)
  for (const { msg } of answers.filter(a => a.msg._tag === 'step_err')) {
    assert.deepEqual(msg.value?.writes ?? {}, {})
    assert.deepEqual(msg.value?.events ?? [], [])
  }
  return { calls, replies: answers.map(a => a.msg.cmd.id), applied: committed.map(a => a.msg.cmd.id),
    errors: committed.filter(a => a.msg._tag === 'step_err').map(a => a.msg.error),
    changes, events: changes.flatMap(change => change.events), checkpoints, head: log.head }
}

function checkWork(log: Awaited<ReturnType<typeof audit>>, count: number, notes: ReturnType<typeof milk>[]) {
  assert.equal(log.calls.length, count)
  assert.equal(new Set(log.calls).size, count)
  assert.deepEqual(log.replies.toSorted(), log.calls.toSorted())
  assert.deepEqual(log.applied.toSorted(), log.calls.toSorted())
  assert.deepEqual(log.events, notes.map(data => ({ _tag: 'event', name: 'saved', data })))
  assert.equal(log.changes.length, notes.length)
  for (const [i, change] of log.changes.entries()) {
    assert.deepEqual(change.writes['["notes"]'], notes.slice(0, i + 1))
    assert.equal(change.writes['["ids"]'], notes[i].id + 1)
    assert.deepEqual(change.reply, notes[i], 'reply disagrees with stored note')
  }
}

for (const same of [false, true]) {
  test(`overlapping saves: ${same ? 'same' : 'fresh'} request`, async () => {
    const journal = memory()
    const waiting = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
    const gated: FencedJournal = { ...journal, async appendFenced(stream, records, expected) {
      if (records.some(r => JSON.parse(r).record.msg?._tag === 'call')) {
        waiting.resolve()
        await release.promise
      }
      return journal.appendFenced(stream, records, expected)
    } }
    const notes = same ? [milk(7)] : [milk(7), milk(8)]
    await session(gated, host => Effect.gen(function* () {
      const reader = host.client()
      const ids = yield* Effect.promise(async () => {
        const save = () => Effect.runPromise(saveMilk(host.client(same ? 'duplicate' : undefined)))
        const first = save()
        await waiting.promise
        const second = save()
        release.resolve()
        return Promise.all([first, second])
      })
      // The first request reached the journal before the second started.
      assert.deepEqual(ids, same ? [7, 7] : [7, 8])
      assert.deepEqual(yield* reader.outputs.active, notes)
    }))
    checkWork(await audit(journal), notes.length, notes)
  })
}

test('Save replies survive without events or outputs', async () => {
  const { args, operations } = Notes
  const Silent = Program.make('Notes', { args, operations, events: {}, outputs: {} })
  const live = Silent.implement(() => Effect.map(NotesLive({ args, emit: () => Effect.void }),
    h => ({ operations: h.operations, outputs: {} })))
  const journal = memory()
  for (const calls of [[['a', 7], ['b', 8]], [['a', 7]]] as const) {
    await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const host = yield* open(Silent, live, journal)
      for (const [id, expected] of calls) {
        assert.deepEqual(yield* host.client(id).operations.save({ text: 'milk' }), milk(expected))
      }
    })))
  }
  const log = await audit(journal)
  assert.deepEqual(log.events, [])
  assert.deepEqual(log.calls, ['a', 'b'])
})

test('a caller leaving cannot give a second Save the unfinished notebook', async () => {
  const journal = memory()
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const gated = Notes.implement(env => Effect.map(NotesLive(env), handlers => ({
    outputs: handlers.outputs,
    operations: { save: Effect.fn(function* (input: { text: string }) {
      const note = yield* handlers.operations.save(input)
      if (input.text === 'first') {
        entered.resolve()
        yield* Effect.promise(() => release.promise)
      }
      return note
    }) },
  })))
  await session(journal, host => Effect.gen(function* () {
    const save = host.client('departed').operations.save({ text: 'first' })
    const first = yield* Effect.forkChild(save)
    yield* Effect.promise(() => entered.promise)
    yield* Fiber.interrupt(first)
    const second = yield* Effect.forkChild(saveMilk(host.client()), { startImmediately: true })
    // Let the second submission reach the host while the first is paused.
    yield* Effect.promise(() => setImmediate())
    const held = yield* Effect.promise(() => audit(journal))
    release.resolve()
    assert.equal(yield* Fiber.join(second), 8)
    assert.deepEqual(held.calls, ['departed'])
    assert.deepEqual(yield* save, { id: 7, text: 'first' })
    assert.deepEqual(yield* host.client().outputs.active, [{ id: 7, text: 'first' }, milk(8)])
  }).pipe(Effect.timeout('4 seconds')), gated)
  checkWork(await audit(journal), 2, [{ id: 7, text: 'first' }, milk(8)])
})

// A request ID names a call, not a number. See lab/save/round-1.md.
test('007 and 7 are distinct Saves, even when the text matches', async () => {
  const journal = memory()
  await session(journal, host => Effect.gen(function* () {
    assert.equal(yield* saveMilk(host.client('007')), 7)
    assert.equal(yield* saveMilk(host.client('7')), 8)
  }))
  await session(journal, host => Effect.gen(function* () {
    assert.equal(yield* saveMilk(host.client('007')), 7)
    assert.deepEqual(yield* host.client().outputs.active, [milk(7), milk(8)])
  }))
})

test('old request survives checkpoint, subsequent changes, conflict and reopen', async t => {
  const journal = memory()
  const notes = Array.from({ length: 65 }, (_, i) => milk(7 + i))
  await session(journal, host => Effect.gen(function* () {
    assert.equal(yield* saveMilk(host.client('original')), 7)
    const fresh = host.client()
    for (const note of notes.slice(1)) assert.equal(yield* saveMilk(fresh), note.id)
    assert.equal(yield* saveMilk(host.client('original')), 7)
  }))
  const before = await audit(journal)
  checkWork(before, notes.length, notes)
  assert.ok(before.checkpoints.some(seq => seq > 1 && seq < before.head))
  t.diagnostic(`checkpoint ${before.checkpoints}, head ${before.head}, ${before.calls.length} calls`)
  await session(journal, host => Effect.gen(function* () {
    const client = host.client('original')
    assert.deepEqual(yield* client.outputs.active, notes)
    assert.equal(yield* saveMilk(client), 7)
    assert.deepEqual(yield* Effect.flip(client.operations.save({ text: 'tea' })), { _tag: 'RequestConflict', id: 'original' })
    assert.equal(yield* saveMilk(client), 7)
    assert.deepEqual(yield* host.client().outputs.active, notes)
  }))
  const after = await audit(journal)
  checkWork(after, notes.length, notes)
  assert.deepEqual(after.calls, before.calls)
  assert.equal(after.head, before.head)
  t.diagnostic(`after replay and conflict: head ${after.head}, ${after.events.length} saved events`)
})

// Delegate to the actual handler so the write, sequence advance and emit have
// already happened when the late failure or reply transformation is introduced.
function variant(mode: 'late' | 'wrong' | 'reordered', ran: number[]) {
  return Notes.implement(Effect.fn(function* (env) {
    const handlers = yield* NotesLive(env)
    const save = Effect.fn(function* (input: { text: string }) {
      const note = yield* handlers.operations.save(input)
      ran.push(note.id)
      if (mode === 'late' && input.text === 'reject') return yield* Effect.fail({ _tag: 'InvalidNote' } as const)
      return { text: note.text, id: mode === 'wrong' ? note.id + 1 : note.id }
    })
    return { ...handlers, operations: { save } }
  }))
}

test('late declared failure rolls back state, sequence and event; replay does not run again', async () => {
  const journal = memory(), ran: number[] = []
  const live = variant('late', ran)
  for (const reopened of [false, true]) {
    await session(journal, host => Effect.gen(function* () {
      const client = host.client('reject-me')
      assert.deepEqual(yield* Effect.flip(client.operations.save({ text: 'reject' })), { _tag: 'InvalidNote' })
      assert.deepEqual(yield* client.outputs.active, [])
      assert.deepEqual(ran, [7])
      if (reopened) {
        assert.equal(yield* saveMilk(host.client()), 7)
        assert.deepEqual(yield* client.outputs.active, [milk(7)])
      }
    }), live)
    const log = await audit(journal)
    checkWork(log, reopened ? 2 : 1, reopened ? [milk(7)] : [])
    assert.deepEqual(log.errors, [{ _tag: 'declined', reply: { _tag: 'InvalidNote' } }])
  }
  assert.deepEqual(ran, [7, 7])
})

for (const mode of ['wrong', 'reordered'] as const) {
  test(`journal comparison control: ${mode} reply`, async () => {
    const journal = memory()
    const id = await session(journal, host => saveMilk(host.client()), variant(mode, []))
    const log = await audit(journal)
    assert.equal(id, log.changes[0].reply.id)
    const compare = () => checkWork(log, 1, [milk(7)])
    if (mode === 'wrong') assert.throws(compare, /reply disagrees with stored note/)
    else compare()
  })
}

test('a queued Save keeps the input it received even if its caller leaves', async () => {
  const journal = memory()
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const held: FencedJournal = { ...journal, async appendFenced(stream, records, expected) {
    if (records.some(r => JSON.parse(r).record.msg?.id === 'first')) {
      entered.resolve()
      await release.promise
    }
    return journal.appendFenced(stream, records, expected)
  } }
  await session(held, host => Effect.gen(function* () {
    const first = yield* Effect.forkChild(saveMilk(host.client('first')))
    yield* Effect.promise(() => entered.promise)
    const input = { text: 'milk' }
    try {
      const waiter = yield* Effect.forkChild(host.client('second').operations.save(input), { startImmediately: true })
      yield* Fiber.interrupt(waiter)
      input.text = 'rice'
    } finally { release.resolve() }
    assert.equal(yield* Fiber.join(first), 7)
    assert.deepEqual(yield* host.client().outputs.active, [milk(7), milk(8)])
    assert.equal(yield* saveMilk(host.client('second')), 8)
  }).pipe(Effect.timeout('4 seconds')))
  checkWork(await audit(journal), 2, [milk(7), milk(8)])
})

test('a bad test ID cannot disable unrelated requests', async () => {
  const journal = memory()
  await session(journal, host => Effect.gen(function* () {
    const refused = yield* Effect.flip(saveMilk(host.client('')))
    assert.deepEqual(refused, { _tag: 'NotAccepted', id: '' })
    checkWork(yield* Effect.promise(() => audit(journal)), 0, [])
    assert.equal(yield* saveMilk(host.client()), 7)
  }))
  checkWork(await audit(journal), 1, [milk(7)])
})
