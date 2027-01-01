// A single-writer disk fixture. Each invocation owns the hosts until it exits.
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Schema } from 'effect'
import { read } from '@kalfa/fabsh'
import { Program } from '@kalfa/program'
import { open } from '@kalfa/program/lab'
import { fileJournal } from '@kampus/tea/node'
import { Notes, NotesLive } from '../../../../examples/notes/whole/Notes.ts'
import { CanRead, Load } from '../../../../examples/notes/whole/Theme.ts'
import { run } from '../fom.ts'
import { close, connect, eligible } from './listeners.mjs'

const [root, script] = process.argv.slice(2)
const trace = (...row) => appendFileSync(join(root, 'trace'), JSON.stringify(row) + '\n')
const Inbox = Program.make('Inbox', {
  args: {}, outputs: {}, events: { received: Notes.events.saved },
  operations: { notify: { input: Notes.events.saved, success: Schema.Int, error: Schema.Never } },
})
const live = Inbox.implement(({ emit }) => Effect.succeed({ outputs: {}, operations: {
  notify: Effect.fn(function* (note) {
    trace('entered', note)
    yield* emit('received', note)
    return note.id
  }),
} }))

// This is one direct call, not general support for one-line handlers in compile().
const text = readFileSync(new URL('notify.fab', import.meta.url), 'utf8')
const tokens = read(text, 'script').tokens.filter(t => !['gap', 'break'].includes(t.kind)).map(t => t.raw)
assert.deepEqual(tokens, ['on', '@mine#saved', '->', '@can', ':', 'notify'])
const when = tokens[1].slice(1).split('#'), binding = tokens[3].slice(1), operation = tokens[5]
assert.equal(Notes.events[when[1]], Inbox.operations[operation].input)
assert.equal(Inbox.operations[operation].error, Schema.Never)
const definition = { when, input: { id: 'input' }, chain: { handlers: [], steps: [
  { kind: 'call', id: 'call', operation: { binding, operation }, success: { id: 'answer' } },
] } }

function file(name) {
  const path = join(root, name)
  return {
    read: () => existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined,
    write(value) {
      writeFileSync(path + '.next', JSON.stringify(value))
      renameSync(path + '.next', path)
    },
  }
}

function* start(program, implementation) {
  const journal = fileJournal(join(root, program.name), { fenced: true })
  const host = yield* open(program, implementation, journal).pipe(
    Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => 'dark'))
  async function rows() {
    const log = await journal.read(JSON.stringify([program.name, 'log']), 0)
    assert.equal(log._tag, 'read')
    return log.entries.map(entry => JSON.parse(entry.record).record)
  }
  const id = (yield* Effect.promise(rows))[0].state.notebook
  return { host, id, rows }
}

// In this complete append-only history every source turn finishes before the next command.
async function events(notes) {
  const rows = await notes.rows()
  const applied = new Set(rows.filter(row => row._tag === 'applied').map(row => row.sourceId))
  return rows.filter(row => row.msg?._tag === 'step_ok' && applied.has(row.id))
    .flatMap(row => row.msg.value.events)
    .map(({ name, data }, index) => ({ source: notes.id, name, data, position: index + 1 }))
}

async function deliver(inbox, listener, event, cut) {
  assert.equal(inbox.id, listener.recipient)
  const state = file(`${listener.id}-${event.position}.json`)
  const occurrence = { id: String(event.position), source: when, data: event.data }
  const call = async (kind, request) => {
    assert.equal(request.notebook, inbox.id)
    assert.deepEqual(request.target, [binding, listener.operation])
    trace(kind, listener.flow, request)
    // The test transport can explicitly decline before the receiver is contacted.
    if (kind === 'send' && cut === 'reject') return { kind: 'notAccepted' }
    const client = kind === 'send' ? inbox.host.client(request.id) :
      inbox.host.recover({ _tag: 'OutcomeUnknown', notebook: inbox.id, id: request.id })
    const value = await Effect.runPromise(client.operations.notify(request.input))
    if (cut === event.data.id && kind === 'send') process.exit(37)
    return { kind: 'success', value }
  }
  const status = await run(definition, occurrence, {
    identify(alias) { assert.equal(alias, binding); return listener.recipient },
    mapped: () => assert.fail('unexpected mapping'), load: state.read, save: (_, row) => state.write(row),
    send: request => call('send', request), lookup: request => call('lookup', request),
  })
  assert.equal(status, cut === 'reject' ? 'pending' : 'done')
}

await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const notes = yield* start(Notes, NotesLive), inbox = yield* start(Inbox, live)
  const book = file('connections.json')
  const rows = () => book.read() ?? []
  for (const [action, key, arg] of JSON.parse(script)) {
    if (action === 'save') yield* notes.host.client(key).operations.save({ text: arg })
    else if (action === 'archive') yield* notes.host.client(key).operations.archive({ id: arg })
    else if (action === 'stop') book.write(close(rows(), key))
    else if (action === 'connect') {
      const head = (yield* Effect.promise(() => events(notes))).length
      const result = connect(rows(), { flow: key, author: arg, source: notes.id, event: when[1],
        recipient: inbox.id, operation, map: { text: 'text' } }, head)
      if (result.kind === 'connected') book.write(result.rows)
      trace(result.kind, result.listener)
    } else {
      assert.equal(action, 'catchUp')
      const log = yield* Effect.promise(() => events(notes))
      for (const listener of rows().filter(row => row.flow === key)) {
        for (const event of eligible(listener, log)) {
          yield* Effect.promise(() => deliver(inbox, listener, event, arg))
        }
      }
    }
  }
})))
