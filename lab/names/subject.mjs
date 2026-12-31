import { Effect, Exit, Scope } from 'effect'
import { open } from '@kalfa/program/lab'
import { memoryJournal } from '@kampus/tea/mem'
import { Notes, NotesLive } from '../../examples/notes/whole/Notes.ts'
import { CanRead, Load } from '../../examples/notes/whole/Theme.ts'
import { Flow, FlowLive } from './Flow.ts'
import { identity, observe } from './observe.mjs'
import { variant } from './variants.mjs'

const journals = keys => Object.fromEntries(keys.map(key => [key, memoryJournal({ fenced: true })]))

async function start(scope, stores, program, setup) {
  const ids = {}, hosts = new Map()
  for (const [slot, journal] of Object.entries(stores)) {
    const host = await Effect.runPromise(open(program, setup, journal).pipe(
      Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => 'dark'),
      Scope.provide(scope),
    ))
    ids[slot] = await identity(journal, program.name)
    hosts.set(ids[slot], host)
  }
  return { ids, hosts }
}

// The caller stores a prepared request until its first send. No retries or
// crash recovery: reopen happens only between completed caller actions.
async function session(scope, stores, caller, change) {
  const { ids: flows, hosts: profiles } = await start(scope, stores.flows, Flow, FlowLive)
  const { ids: books, hosts: notebooks } = await start(scope, stores.books, Notes, NotesLive)
  const flow = (key, id) => profiles.get(flows[key]).client(id).operations
  async function deliver({ notebook, id, text }) {
    const recipient = notebooks.get(notebook)
    if (!recipient) throw new Error('Original notebook unavailable')
    return Effect.runPromise(recipient.client(id).operations.save({ text }))
  }
  async function act([action, ...args]) {
    switch (action) {
      case 'bind': {
        const [key, name, book] = args
        await Effect.runPromise(flow(key).bind({ name, notebook: books[book] }))
        change.bind?.(key, name, book)
        return null
      }
      case 'represent':
        caller.personal.ada = args[0]
        change.represent?.(args[0])
        return null
      case 'prepare': {
        const [actor, where, name, id, text] = args
        const key = where === 'project' ? 'project' : caller.personal[actor]
        const input = { id, actor, name, text }
        const target = change.prepare?.(key, input) ?? { flow: key, input }
        const request = await Effect.runPromise(flow(target.flow, id).prepare(target.input))
        if (request.notebook === null) {
          change.unbound?.(key, request)
          return 'unbound'
        }
        const held = change.hold?.(key, request, books) ?? request
        caller.pending.set(id, structuredClone(held))
        return request
      }
      case 'send': {
        const [id] = args
        const held = caller.pending.get(id)
        if (!held) {
          // A faulty caller can report the right result while doing real work.
          const leak = change.missing?.(id, books, caller.pending)
          if (leak) await deliver(leak)
          return 'unbound'
        }
        const request = change.send?.(held, books) ?? held
        const reply = await deliver(request)
        caller.pending.delete(id)
        const rebind = change.after?.(request, books)
        if (rebind) await Effect.runPromise(flow(rebind.flow).bind({ name: rebind.name, notebook: rebind.notebook }))
        return reply
      }
      case 'reopen': return null
      default: throw new Error(`Unknown action ${action}`)
    }
  }
  return async action => {
    const result = await act(action)
    return { result, books: { ...books }, flows: { ...flows }, ...await observe(stores, flows, books) }
  }
}

let scenarios = 0
export async function run(actions) {
  if (++scenarios > 24) throw new Error('More than 24 scenarios')
  const change = variant(process.env.DIAGNOSTIC_VARIANT ?? 'original')
  const stores = { flows: journals(['a1', 'a2', 'n1', 'project']), books: journals(['A', 'B', 'C', 'D']) }
  let caller = { personal: { ada: 'a1', noor: 'n1' }, pending: new Map() }
  let scope = await Effect.runPromise(Scope.make())
  const trace = []
  try {
    let step = await session(scope, stores, caller, change)
    for (const action of actions) {
      if (action[0] === 'reopen') {
        await Effect.runPromise(Scope.close(scope, Exit.void))
        const [personal, pending] = JSON.parse(JSON.stringify([caller.personal, [...caller.pending]]))
        caller = { personal, pending: new Map(pending) }
        change.reopen?.()
        scope = await Effect.runPromise(Scope.make())
        step = await session(scope, stores, caller, change)
      }
      trace.push(await step(action))
    }
    return trace
  } finally {
    await Effect.runPromise(Scope.close(scope, Exit.void))
  }
}
