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
  | { kind: 'notAccepted' }
export type IO = {
  identify: (alias: string) => string
  load: (occurrenceId: string) => unknown
  save: (occurrenceId: string, checkpoint: unknown) => void
  send: (request: Request) => Promise<Outcome>
  lookup: (request: Request) => Promise<Outcome>
}

export function errorTag(schema: Schema.Top): string | undefined {
  if (typeof schema !== 'function' || !(schema.prototype instanceof Error)) return undefined
  const tag = (schema as { fields?: Schema.Struct.Fields }).fields?._tag?.ast
  return tag?._tag === 'Literal' && typeof tag.literal === 'string' ? tag.literal : undefined
}

function declaration(catalog: Catalog, alias: string) {
  if (!Object.hasOwn(catalog, alias)) throw new Error(`Missing Program ${alias}`)
  return catalog[alias]!
}

export function operation(catalog: Catalog, [alias, name]: Endpoint) {
  const ops = declaration(catalog, alias).operations
  if (!Object.hasOwn(ops, name)) throw new Error(`Missing operation ${alias}.${name}`)
  return ops[name]!
}

export function check(route: Route, catalog: Catalog): void {
  const [source, event] = route.when
  const events = declaration(catalog, source).events
  if (!Object.hasOwn(events, event)) throw new Error(`Missing event ${source}.${event}`)
  const call = operation(catalog, route.call)
  const then = operation(catalog, route.then)
  if (events[event] !== call.input) throw new Error('Event must match call input')
  if (call.success !== then.input) throw new Error('Call success must match then input')
  if (!route.onError || route.onError[0] !== call.error || errorTag(call.error) === undefined) {
    throw new Error('onError must match the declared tagged error class')
  }
  const [, alias, name] = route.onError
  const handler = operation(catalog, [alias, name])
  if (handler.input !== call.error) throw new Error('Handler input must be the declared error class')
  if (then.error !== Schema.Never || handler.error !== Schema.Never) {
    throw new Error('Terminal operations must not declare errors')
  }
}

type Leg = 'call' | 'then' | 'onError'
type Pin = Omit<Request, 'input'>
type Checkpoint = Record<Leg, Pin> & { stage: Leg | 'done', retry?: Leg }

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
  const { retry, ...state }: Checkpoint = saved ?? {
    stage: 'call',
    call: pin('call', route.call),
    then: pin('then', route.then),
    onError: pin('onError', [alias, name]),
  }

  async function invoke(leg: Leg, request: Request, fresh: boolean) {
    if (!fresh && retry !== leg) return io.lookup(request)
    // Consume permission before sending: an interrupted send is lookup-only.
    io.save(id, { ...state, stage: leg })
    const result = await io.send(request)
    if (result.kind === 'notAccepted') io.save(id, { ...state, stage: leg, retry: leg })
    return result
  }

  const first = { ...state.call, input: data }
  if (saved && io.identify(first.target[0]) !== first.notebook) return 'pending'
  const answer = await invoke('call', first, !saved)
  if (answer.kind === 'unknown' || answer.kind === 'notAccepted') return 'pending'

  // Re-read the original answer on restart so errors retain their class.
  const leg = answer.kind === 'success' ? 'then' : 'onError'
  const input = answer.kind === 'success' ? answer.value : answer.error
  const last = { ...state[leg], input }
  if (state.stage !== 'call' && state.stage !== leg) return 'pending'
  if (io.identify(last.target[0]) !== last.notebook) return 'pending'
  const result = await invoke(leg, last, state.stage === 'call')
  if (result.kind !== 'success') return 'pending'

  io.save(id, { ...state, stage: 'done' })
  return 'done'
}
