import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Exit, Scope, Schema as S } from 'effect'
import { Program, State } from '@kalfa/program'
import { open } from '@kalfa/program/lab'
import { fileJournal } from '@kampus/tea/node'
import { Notes, NotesLive } from '../../../../examples/notes/whole/Notes.ts'
import { CanRead, Load } from '../../../../examples/notes/whole/Theme.ts'
import { run as evaluate } from '../fom.ts'
import { Brief, plan } from './plan.mjs'

export const read = (dir, key) => JSON.parse(readFileSync(join(dir, key), 'utf8'))
export const write = (dir, key, value) => writeFileSync(join(dir, key), JSON.stringify(value))
const trace = (dir, kind, value) => appendFileSync(join(dir, 'trace'), JSON.stringify({kind, value}) + '\n')
const records = dir => readFileSync(join(dir, 'trace'), 'utf8').trim().split('\n').filter(Boolean).map(s => JSON.parse(s))
const journal = (dir, name) => fileJournal(join(dir, name), { fenced: true })
const notebook = (dir, name) => Effect.gen(function* () {
  const store = journal(dir, name)
  const host = yield* open(Notes, NotesLive, store).pipe(
    Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => 'dark'))
  const [birth] = yield* Effect.promise(() => journalRows(store, Notes))
  const identity = {name, notebook: birth.state.notebook}
  return {identity, client() {
    const client = host.client()
    return {operations:client.operations, outputs:{...client.outputs,
      active: Effect.tap(client.outputs.active, notes => Effect.sync(() => trace(dir,'output',{...identity,notes}))),
    }}
  }}
})
const perform = job => Effect.runPromise(Effect.scoped(job))

// Complete both creations and close every handle before the first job process.
export async function prepare(dir, books) {
  write(dir, 'queue', [])
  write(dir, 'checkpoints', [])
  write(dir, 'online', true)
  write(dir, 'published', 0)
  writeFileSync(join(dir, 'trace'), '')
  for (const name of ['mine', 'can']) {
    await perform(Effect.gen(function* () {
      const client = (yield* notebook(dir, name)).client()
      for (const text of books[name]) yield* client.operations.save({text})
    }))
    const rows = await log(dir, name, Notes)
    trace(dir, 'prepared', {name, notebook: rows[0].state.notebook, events: emissions(rows)})
  }
}
const edit = (client, step) => step.op === 'add' ? client.operations.save({text: step.text}) : client.operations.archive({id: step.id})
export const externalEdit = (dir, step) => perform(Effect.flatMap(notebook(dir, step.book), host => edit(host.client(), step)))

// As in flow/host.ts: inspect applied records, never infer an event from a reply.
const log = (dir, key, program) => journalRows(journal(dir,key),program)
async function journalRows(store, program) {
  const page = await store.read(JSON.stringify([program.name, 'log']), 0)
  if (page._tag !== 'read') throw Error(`No journal: ${program.name}`)
  return page.entries.map(entry => JSON.parse(entry.record).record)
}
function emissions(rows) {
  const applied = new Set(rows.filter(row => row._tag === 'applied').map(row => row.sourceId))
  return rows.flatMap(row => row._tag === 'message' && row.msg._tag === 'step_ok' && applied.has(row.id)
    ? row.msg.value.events : [])
}
const briefLog = dir => log(dir, 'brief', Brief)
export async function snapshot(dir, exit = null) {
  const entries = records(dir)
  const all = kind => entries.filter(item => item.kind === kind).map(item => item.value)
  return {
    pending: read(dir, 'queue').map(row => row.id), reads: all('read'),
    saved: all('waiting').map(checkpoint => checkpoint.request.input),
    sends: all('send').map(req => req.input), lookups: all('lookup').map(req => req.input),
    inputs: all('input'), replies: all('reply'), reports: emissions(await briefLog(dir)).map(event => event.data),
    public: all('receive'), exit,
  }
}
export async function evidence(dir) {
  return { trace: records(dir), brief: await briefLog(dir), listener: await log(dir, 'listener', Listener),
    mine: await log(dir, 'mine', Notes), can: await log(dir, 'can', Notes) }
}
const liveBrief = dir => Brief.implement(({ emit }) => Effect.succeed({ outputs: {}, operations: {
  review: Effect.fn(function* (packet) {
    trace(dir, 'input', packet)
    const {path, change} = packet
    const notes = packet.notes.filter(row => row.text.startsWith(path + ':'))
    yield* emit('reported', {path, change, ids: notes.map(row => row.id)})
    return {path, change, notes}
  }),
} }))
const entries = S.Array(S.Json)
const Listener = Program.make('Listener', { args: {}, events: {}, outputs: {entries},
  operations: { receive: { input: S.Json, success: S.Boolean, error: S.Never } } })
const liveListener = dir => Listener.implement(Effect.fn(function* () {
  const { inbox } = yield* State.Struct({ inbox: State.make(entries, []) })
  return { outputs: { entries: inbox.get }, operations: {
    receive: Effect.fn(function* (event) {
      trace(dir, 'receive', event)
      yield* inbox.update(all => [...all, event])
      return true
    }),
  } }
}))

// Local host pieces shared with the two-routes experiment.
export { trace, records, journal, notebook, perform, edit, log, emissions, liveBrief, Listener, liveListener }

// Single-writer local host. Only the indicated two cuts are supported, not
// arbitrary failures inside the queue, cursor or listener updates.
export async function session(dir, source, start, steps) {
  const { directory, book, files, report, selected, definition, forward } = plan(source, start, {mine:true, can:true})
  // File names may fold case and have length limits. Keep event IDs as data.
  const checkpoints = new Map(read(dir, 'checkpoints'))
  const queue = read(dir, 'queue')
  await perform(Effect.gen(function* () {
    const owner = yield* Effect.scope
    let handle, client
    const attach = Effect.gen(function* () {
      handle = yield* Scope.fork(owner, 'sequential')
      const bookHost = yield* notebook(dir, selected).pipe(Effect.provideService(Scope.Scope, handle))
      client = bookHost.client()
      trace(dir, 'open', bookHost.identity)
    })
    if (read(dir, 'online')) yield* attach
    const host = yield* open(Brief, liveBrief(dir), journal(dir, 'brief'))
    // Observe the actual API used, not only what the evaluator requested.
    const observe = (api, method, id) => ({operations: {
      review: input => Effect.gen(function* () {
        trace(dir, 'invoked', {method, id, input})
        return yield* api.operations.review(input)
      }),
    }})
    const brief = {
      client: id => observe(host.client(id), 'client', id),
      recover: pending => observe(host.recover(pending), 'recover', pending.id),
    }
    const listener = (yield* open(Listener, liveListener(dir), journal(dir, 'listener'))).client()
    const [birth] = yield* Effect.promise(() => briefLog(dir))
    if (birth._tag !== 'birth') throw Error('Missing Brief identity')
    const identify = alias => {
      if (alias !== report) throw Error('Unknown receiver')
      return birth.state.notebook
    }
    trace(dir, 'attach', {pid: process.pid, selected, receiver: birth.state.notebook})

    async function dispatch(kind, request, cut) {
      const {target: [alias, operation], notebook, id, input} = request
      if (identify(alias) !== notebook) throw Error('Wrong Brief notebook')
      const recipient = kind === 'send' ? brief.client(id) : brief.recover({_tag:'OutcomeUnknown', notebook, id})
      trace(dir, kind, request)
      const value = await Effect.runPromise(recipient.operations[operation](input))
      // At the transport boundary: recipient has answered, evaluator hasn't heard.
      if (cut === 'answered') process.exit(72)
      return { kind: 'success', value }
    }
    async function drain(cut) {
      while (queue.length) {
        const occurrence = queue[0]
        async function call(kind, request) {
          const answer = await dispatch(kind, request, cut)
          trace(dir, 'reply', answer.value)
          return answer
        }
        const result = await evaluate(definition, occurrence, {
          identify,
          load: id => structuredClone(checkpoints.get(id)),
          save(id, value) {
            checkpoints.set(id, structuredClone(value))
            write(dir, 'checkpoints', [...checkpoints])
            trace(dir, value.kind, new Map(read(dir, 'checkpoints')).get(id))
          },
          mapped(value) {
            trace(dir, 'mapped', value)
            if (cut === 'mapped') process.exit(71)
          },
          async readOutput(alias, name) {
            if (alias !== book) throw Error('Wrong binding')
            if (!client) return undefined
            const notes = await Effect.runPromise(client.outputs[name])
            trace(dir, 'read', { book: selected, change: occurrence.id, notes })
            return notes
          },
          send: request => call('send', request), lookup: request => call('lookup', request),
        })
        if (result !== 'done') break
        queue.shift()
        write(dir, 'queue', queue)
      }
      const events = emissions(await briefLog(dir))
      for (const event of events.slice(read(dir, 'published'))) {
        if (forward && event.name === 'reported') await Effect.runPromise(listener.operations.receive(event.data))
      }
      write(dir, 'published', events.length)
    }
    for (const step of steps) {
      switch (step.op) {
        case 'offline':
          yield* Scope.close(handle, Exit.succeed(undefined))
          client = undefined
          write(dir, 'online', false)
          break
        case 'online':
          yield* attach
          write(dir, 'online', true)
          yield* Effect.promise(() => drain())
          break
        case 'archive': case 'add':
          if (step.book === selected) yield* edit(client, step)
          else yield* Effect.promise(() => externalEdit(dir, step))
          break
        case 'scan': {
          const {path, change} = step
          const name = path.slice(directory.length + 1)
          if (!path.startsWith(directory + '/') || !name || name.includes('/') || name === '.' || name === '..') break
          queue.push({ id: change, source: [files, 'scanned'], data: {path, change} })
          write(dir, 'queue', queue)
          yield* Effect.promise(() => drain(step.cut))
          break
        }
        case 'restart': yield* Effect.promise(() => drain()); break
        case 'inspect': break
        default: throw Error('Unexpected step')
      }
      const state = yield* Effect.promise(() => snapshot(dir))
      appendFileSync(join(dir, 'observations'), JSON.stringify(state) + '\n')
    }
  }))
}
