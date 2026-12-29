import type { Program } from '@kalfa/program'
import { Schema } from 'effect'

export type Catalog = Readonly<Record<string, Program.Declaration>>
export type Endpoint = readonly [string, string]
export type Route = {
  when: Endpoint
  call: Endpoint
  then: Endpoint
  onError?: readonly [Schema.Top, ...Endpoint]
}
export type Occurrence = { id: string, source: Endpoint, data: unknown }
export type Request = { target: Endpoint, notebook: string, id: string, input: unknown }
export type Outcome =
  | { kind: 'success', value: unknown }
  | { kind: 'failure', error: unknown }
  | { kind: 'unknown' }
export type IO = {
  identify: (alias: string) => string
  load: (occurrenceId: string) => unknown
  save: (occurrenceId: string, checkpoint: unknown) => void
  send: (request: Request) => Promise<Outcome>
  lookup: (request: Request) => Promise<Outcome>
}

function isTaggedError(schema: Schema.Top): boolean {
  if (typeof schema !== 'function' || !(schema.prototype instanceof Error)) return false
  const tag = (schema as { fields?: Schema.Struct.Fields }).fields?._tag?.ast
  return tag?._tag === 'Literal' && typeof tag.literal === 'string'
}

export function check(route: Route, catalog: Catalog): void {
  function operation([alias, name]: Endpoint) {
    const ops = catalog[alias]?.operations
    if (!ops || !Object.hasOwn(ops, name)) throw new Error(`Missing operation ${alias}.${name}`)
    return ops[name]!
  }

  const [source, event] = route.when
  const call = operation(route.call)
  const then = operation(route.then)
  if (catalog[source]?.events[event] !== call.input) throw new Error('Event must match call input')
  if (call.success !== then.input) throw new Error('Call success must match then input')
  if (!route.onError || route.onError[0] !== call.error || !isTaggedError(call.error)) {
    throw new Error('onError must match the declared tagged error class')
  }
  const [, alias, name] = route.onError
  const handler = operation([alias, name])
  if (handler.input !== call.error) throw new Error('Handler input must be the declared error class')
  if (then.error !== Schema.Never || handler.error !== Schema.Never) {
    throw new Error('Terminal operations must not declare errors')
  }
}

type Leg = 'call' | 'then' | 'onError'
type Pin = Omit<Request, 'input'>
type Checkpoint = Record<Leg, Pin> & { stage: Leg | 'done' }

export async function run(route: Route, catalog: Catalog, occurrence: Occurrence, io: IO): Promise<'done' | 'pending'> {
  check(route, catalog)
  const { id, source, data } = occurrence
  if (source[0] !== route.when[0] || source[1] !== route.when[1]) return 'done'

  const saved = io.load(id) as Checkpoint | undefined
  if (saved?.stage === 'done') return 'done'
  function pin(leg: Leg, target: Endpoint): Pin {
    return { target, notebook: io.identify(target[0]), id: JSON.stringify([id, leg]) }
  }
  const [, alias, name] = route.onError!
  const state: Checkpoint = saved ?? {
    stage: 'call',
    call: pin('call', route.call),
    then: pin('then', route.then),
    onError: pin('onError', [alias, name]),
  }

  // A saved stage may already have been sent, even if no reply reached us.
  const first = { ...state.call, input: data }
  if (saved && io.identify(first.target[0]) !== first.notebook) return 'pending'
  if (!saved) io.save(id, state)
  const answer = saved ? await io.lookup(first) : await io.send(first)
  if (answer.kind === 'unknown') return 'pending'

  // Re-read the original answer on restart so errors retain their class.
  const leg = answer.kind === 'success' ? 'then' : 'onError'
  const input = answer.kind === 'success' ? answer.value : answer.error
  const last = { ...state[leg], input }
  if (state.stage !== 'call' && state.stage !== leg) return 'pending'
  if (io.identify(last.target[0]) !== last.notebook) return 'pending'
  const fresh = state.stage === 'call'
  if (fresh) io.save(id, { ...state, stage: leg })
  const result = fresh ? await io.send(last) : await io.lookup(last)
  if (result.kind !== 'success') return 'pending'

  io.save(id, { ...state, stage: 'done' })
  return 'done'
}
