import { read, type Line } from '@kalfa/fabsh'

type Need = { role: string, operation: string }
type Entry = string | { needs: readonly Need[] } | { offers: readonly string[] }
type Room = ReadonlyMap<string, Entry>
type Use = Need & { path: string[], provider: string | null }
type Call = Need & { path: string[], request: number }
type Listener = (call: Call) => void
type Host = {
  start: (path: string[]) => void
  open: (alias: string) => Listener
  send: (provider: string | null, call: Call) => void
}
type Project = ReadonlyMap<string, { offers: readonly string[], receive: Listener }>
type Start = Extract<Line, { _tag: 'start' }>

function script(text: string, room: Room, wrapper: boolean) {
  const { normalized, faults } = read(text, 'script')
  if (faults[0]) throw new Error(faults[0].explanation)
  const imports = new Map<string, Entry>()
  const starts = new Map<string, Start>()
  let declared = false
  for (const line of normalized) {
    if (line._tag === 'import') {
      const name = line.name.text
      const entry = room.get(name)
      if (line.room.text !== '.' || imports.has(name) || entry === undefined)
        throw new Error(`Invalid import: ${name}`)
      imports.set(name, entry)
    } else if (line._tag === 'args') {
      const [arg] = line.items
      if (!wrapper || declared || line.items.length !== 1 || arg?.name.text !== 'request' || arg.type || arg.default)
        throw new Error('Expected one args --request in a wrapper only')
      declared = true
    } else if (line._tag === 'start' && line.program._tag === 'program') {
      const alias = line.alias?.text
      if (!alias || starts.has(alias)) throw new Error('Every start needs a unique alias')
      starts.set(alias, line)
    } else throw new Error(`Unsupported line: ${line._tag}`)
  }
  if (wrapper && !declared) throw new Error('Missing args --request')
  return { imports, starts }
}

function requestOf(start: Start, forwarded?: number): number {
  const [arg] = start.args
  if (start.args.length !== 1 || arg?.name.text !== 'request') throw new Error('Expected one --request')
  const value = arg.value
  if (forwarded !== undefined) {
    if (start.bindings || value._tag !== 'reference' || value.text !== 'request')
      throw new Error('Wrappers can only forward --request $request')
    return forwarded
  }
  if (value._tag !== 'word' || !/^[1-9][0-9]*$/.test(value.text) || !Number.isSafeInteger(Number(value.text)))
    throw new Error('Expected a positive safe decimal request')
  return Number(value.text)
}

function checkOffers(listener: string, offers: readonly string[] | undefined, call: Call) {
  if (!offers?.includes(call.operation))
    throw new Error(`${listener} cannot provide ${call.role}.${call.operation} at ${call.path.join(' > ')}`)
}

export function inspect(source: string, room: Room): { uses: Use[], run(project: Project, host: Host): void } {
  const paths: string[][] = []
  const locals = new Map<string, readonly string[]>()
  const active = new Set<string>()
  const dispatches: { provider: string | null, call: Call }[] = []

  function bind(start: Start, calls: Call[], scope: ReturnType<typeof script>) {
    const bindings = new Map<string, string>()
    if (start.bindings?.length === 0) throw new Error('Empty binding list')
    for (const { field, value } of start.bindings ?? []) {
      const role = field.text
      if (bindings.has(role) || !calls.some(call => call.role === role))
        throw new Error(`Duplicate or unused binding: ${role}`)
      const alias = value.text
      if (!locals.has(alias)) {
        const target = scope.starts.get(alias)
        if (!target) throw new Error(`No local listener named @${alias}`)
        const entry = scope.imports.get(target.program.text)
        if (!entry || typeof entry === 'string' || !('offers' in entry))
          throw new Error(`@${alias} is not a listener`)
        throw new Error(`Start @${alias} before ${start.alias!.text}`)
      }
      bindings.set(role, alias)
    }
    for (const call of calls) {
      const provider = bindings.get(call.role) ?? null
      if (provider !== null) checkOffers(`Local listener @${provider}`, locals.get(provider), call)
      dispatches.push({ provider, call })
    }
  }

  // Expand a whole child before applying its caller's bindings, once per start.
  function expand(text: string, prefix: string[], forwarded?: number): Call[] {
    const scope = script(text, room, forwarded !== undefined)
    const calls: Call[] = []
    for (const [alias, start] of scope.starts) {
      const name = start.program.text
      const entry = scope.imports.get(name)
      if (entry === undefined) throw new Error(`Not imported: ${name}`)
      const path = [...prefix, alias]
      paths.push(path)
      if (typeof entry !== 'string' && 'offers' in entry) {
        if (forwarded !== undefined || start.args.length || start.bindings)
          throw new Error(`Invalid listener start: ${alias}`)
        locals.set(alias, entry.offers)
        continue
      }
      const request = requestOf(start, forwarded)
      let child: Call[]
      if (typeof entry === 'string') {
        if (active.has(name)) throw new Error(`Cycle at ${name}`)
        active.add(name)
        child = expand(entry, path, request)
        active.delete(name)
      } else {
        child = entry.needs.map(({ role, operation }) => ({ role, operation, path, request }))
      }
      calls.push(...child)
      if (forwarded === undefined) bind(start, child, scope)
    }
    if (!calls.length) throw new Error('Expected a consumer start')
    return calls
  }

  expand(source, [])
  return {
    uses: dispatches.map(({ provider, call: { role, operation, path } }) => ({ role, operation, path, provider })),
    run(project, host) {
      for (const { provider, call } of dispatches) {
        if (provider === null) checkOffers(`Project listener @${call.role}`, project.get(call.role)?.offers, call)
      }
      const listeners = new Map<string, Listener>()
      for (const path of paths) host.start(path)
      for (const alias of locals.keys()) listeners.set(alias, host.open(alias))
      for (const { provider, call } of dispatches) {
        host.send(provider, call)
        if (provider === null) project.get(call.role)!.receive(call)
        else listeners.get(provider)!(call)
      }
    },
  }
}
