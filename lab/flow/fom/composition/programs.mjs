import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Schema as S } from 'effect'
import { Program, State } from '@kalfa/program'
import { open } from '@kalfa/program/lab'
import { fileJournal } from '@kampus/tea/node'
import { Notes, NotesLive } from '../../../../examples/notes/whole/Notes.ts'
import { CanRead, Load } from '../../../../examples/notes/whole/Theme.ts'
import { Watch, Brief, Audit, entries } from './plan.mjs'

export const read = (dir, key) => JSON.parse(readFileSync(join(dir, key), 'utf8'))
export const write = (dir, key, value) => writeFileSync(join(dir, key), JSON.stringify(value))
export const trace = (dir, kind, value) => appendFileSync(join(dir, 'trace'), JSON.stringify({kind, value}) + '\n')
export const records = dir => readFileSync(join(dir, 'trace'), 'utf8').trim().split('\n').filter(Boolean).map(s => JSON.parse(s))
export const journal = (dir, name) => fileJournal(join(dir, name), { fenced: true })
export const perform = job => Effect.runPromise(Effect.scoped(job))
export const log = (dir, key, program) => journalRows(journal(dir,key),program)
async function journalRows(store, program) {
  const page = await store.read(JSON.stringify([program.name, 'log']), 0)
  if (page._tag !== 'read') throw Error(`No journal: ${program.name}`)
  return page.entries.map(entry => JSON.parse(entry.record).record)
}
export function emissions(rows) {
  const applied = new Set(rows.filter(row => row._tag === 'applied').map(row => row.sourceId))
  return rows.flatMap(row => row._tag === 'message' && row.msg._tag === 'step_ok' && applied.has(row.id)
    ? row.msg.value.events : [])
}

export const notebook = (dir, name) => Effect.gen(function* () {
  const store = journal(dir, name)
  const host = yield* open(Notes, NotesLive, store).pipe(
    Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => 'dark'))
  const [birth] = yield* Effect.promise(() => journalRows(store, Notes))
  const identity = {name, notebook: birth.state.notebook}
  return {identity, recover:host.recover, client(request) {
    const client = host.client(request)
    return {operations:client.operations, outputs:{...client.outputs,
      active: Effect.tap(client.outputs.active, notes => Effect.sync(() => trace(dir,'output',{...identity,notes}))),
    }}
  }}
})
export const edit = (client, step) => step.op === 'add'
  ? client.operations.save({text: step.text}) : client.operations.archive({id: step.id})
export const bookNames = ['mine', 'can']
export function externalEdit(dir, step) {
  if (!bookNames.includes(step.book)) throw Error('Unknown notebook')
  return perform(Effect.flatMap(notebook(dir, step.book), host => edit(host.client(), step)))
}

// Close the existing notebooks before the first process starts. A new worker
// receives only the script, the start command and its next steps, never rows.
export async function prepare(dir, books) {
  write(dir, 'queue', [])
  write(dir, 'checkpoints', [])
  write(dir, 'online', true)
  write(dir, 'published', 0)
  writeFileSync(join(dir, 'trace'), '')
  for (const name of bookNames) {
    await perform(Effect.gen(function* () {
      const client = (yield* notebook(dir, name)).client()
      for (const text of books[name]) yield* client.operations.save({text})
    }))
    const rows = await log(dir, name, Notes)
    trace(dir, 'prepared', {name, notebook: rows[0].state.notebook, events: emissions(rows)})
  }
}

// Only the file change comes from the outside. Each Watch applies its own path.
export const liveWatch = Watch.implement(({args, emit}) => {
  const prefix = args.path + '/'
  return Effect.succeed({outputs:{}, operations:{
    scan: Effect.fn(function* (change) {
      if (!change.path.startsWith(prefix)) return false
      const file = change.path.slice(prefix.length)
      if (!file || file === '.' || file === '..' || file.includes('/')) return false
      yield* emit('scanned', change)
      return true
    }),
  }})
})

export const liveBrief = dir => Brief.implement(({ emit }) => Effect.succeed({ outputs: {}, operations: {
  review: Effect.fn(function* (packet) {
    trace(dir, 'input', packet)
    const {path, change} = packet
    const notes = packet.notes.filter(row => row.text.startsWith(path + ':'))
    yield* emit('reported', {path, change, ids: notes.map(row => row.id)})
    return {path, change, notes}
  }),
} }))
export const liveAudit = dir => Audit.implement(Effect.fn(function* () {
  const { scans } = yield* State.Struct({ scans: State.make(entries, []) })
  return { outputs: { entries: scans.get }, operations: {
    record: Effect.fn(function* (scan) {
      trace(dir, 'record', scan)
      yield* scans.update(all => [...all, scan])
      return true
    }),
  } }
}))
const inboxEntries = S.Array(S.Json)
export const Listener = Program.make('Listener', { args: {}, events: {}, outputs: {entries:inboxEntries},
  operations: { receive: { input: S.Json, success: S.Boolean, error: S.Never } } })
export const liveListener = dir => Listener.implement(Effect.fn(function* () {
  const { inbox } = yield* State.Struct({ inbox: State.make(inboxEntries, []) })
  return { outputs: { entries: inbox.get }, operations: {
    receive: Effect.fn(function* (event) {
      trace(dir, 'receive', event)
      yield* inbox.update(all => [...all, event])
      return true
    }),
  } }
}))
