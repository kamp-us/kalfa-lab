// Single-writer test adapter. The Lab package has no public event stream or recipient ID yet.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { read } from '@kalfa/fabsh'
import { fileJournal } from '@kampus/tea/node'
import type { FencedJournal } from '@kampus/tea/persistence'
import { open, type Host, type Startup } from '@kalfa/program/lab'
import type { Program, HostFailure } from '@kalfa/program'
import { Effect, Result, Schema } from 'effect'
import { compile } from './compile.ts'
import { run, type IO, type Occurrence, type Outcome, type Request } from './flow.ts'
import { checking, Checks, feedback, Feedback, NeedsDecision, repairing, Repair,
  type Comment, type Finding, type Proposal } from './overnight.ts'

type Services = {
  prepare: (comment: Comment) => Effect.Effect<string, NeedsDecision>
  inspect: (proposal: Proposal) => Effect.Effect<Omit<Finding, 'comment'>>
  observe: (kind: 'send' | 'lookup', request: Request, result: Outcome) => void
}

export function checkpoints(directory: string) {
  const path = (id: string) => join(directory, Buffer.from(id).toString('base64url') + '.json')
  return {
    load: (id: string) => existsSync(path(id)) ? JSON.parse(readFileSync(path(id), 'utf8')) : undefined,
    save(id: string, state: unknown) {
      const file = path(id)
      writeFileSync(file + '.next', JSON.stringify(state))
      renameSync(file + '.next', file)
    },
  }
}

export function stream(journal: FencedJournal, alias: string, name: string) {
  return Effect.promise(async () => {
    const log = await journal.read(JSON.stringify([name, 'log']), 0)
    if (log._tag !== 'read') throw new Error(`Cannot open ${name}`)
    const rows = log.entries.map(entry => JSON.parse(entry.record).record)
    const birth = rows[0]
    if (birth?._tag !== 'birth') throw new Error(`Missing recipient for ${name}`)
    const notebook: string = birth.state.notebook
    const applied = new Set(rows.filter(row => row._tag === 'applied').map(row => row.sourceId))
    const events: Occurrence[] = []
    for (const row of rows) {
      if (row._tag !== 'message' || row.msg._tag !== 'step_ok' || !applied.has(row.id)) continue
      for (const [index, event] of row.msg.value.events.entries()) {
        events.push({ id: JSON.stringify([notebook, row.id, index]), source: [alias, event.name], data: event.data })
      }
    }
    return { notebook, events }
  })
}

export function bind<D extends Program.Declaration>(notebook: string, program: D, host: Host<D>) {
  return { notebook, program, call(kind: 'send' | 'lookup', id: string, name: string, input: unknown) {
    const op = program.operations[name]
    if (!op || !Schema.is(op.input)(input)) throw new Error(`Unexpected input for ${name}`)
    const client = kind === 'send' ? host.client(id) : host.recover({ _tag: 'OutcomeUnknown', notebook, id })
    return client.operations[name]!(input)
  } }
}

// Keep each declaration paired with its implementation, without opening a notebook on import.
export class Native<D extends Program.Declaration & { name: string }> {
  readonly program: D
  readonly #setup: Program.Setup<D>
  constructor(program: D, setup: Program.Setup<NoInfer<D>>) {
    this.program = program
    this.#setup = setup
    Object.freeze(this)
  }

  static isEntry(value: unknown): value is Entry {
    return value instanceof Native && #setup in value
  }

  connect(alias: string, journal: FencedJournal, ...start: Startup<D>) {
    const program = this.program
    const setup = this.#setup
    return Effect.gen(function* () {
      const host = yield* open(program, setup, journal, ...start)
      const log = stream(journal, alias, program.name)
      const { notebook } = yield* log
      return { alias, ...bind(notebook, program, host), log, outputs: host.client().outputs }
    })
  }
}

export function localPrograms(services: Services) {
  return {
    feedback: new Native(Feedback, feedback),
    repair: new Native(Repair, repairing(services.prepare)),
    checks: new Native(Checks, checking(services.inspect)),
  }
}

type Programs = ReturnType<typeof localPrograms>
type Entry = Pick<Native<Program.Declaration & { name: string }>, 'program' | 'connect'>
type Room<E> = Readonly<Record<string, E | string>>
type Script<E = Programs[keyof Programs]> = { tree: Readonly<Record<string, Room<E>>>, path: string, from: string }
type Wrap = (alias: string, store: FencedJournal) => FencedJournal

// The earlier direct route keeps its two-call parser. The mapped examples use fom/engine.ts.
export function prepareScript({ tree, path }: Script<Entry>) {
  const room = posix.dirname(path), file = posix.basename(path)
  const here = posix.isAbsolute(path) && Object.hasOwn(tree, room) && tree[room]
  if (!here) throw new Error(`Missing room ${room}`)
  const source = Object.hasOwn(here, file) && here[file]
  if (typeof source !== 'string') throw new Error(`Missing script ${path}`)

  // Only a handler begins with “on @”; “on as ...” is an ordinary start.
  const split = source.search(/(?:^|[\r\n])[ \t]*on[ \t]+@/)
  if (split < 0) throw new Error('Missing handler')
  const { normalized, faults } = read(source.slice(0, split), 'script')
  if (faults[0]) throw new Error(faults[0].explanation)
  const imports = new Map<string, Entry>()
  const starts = new Map<string, Entry>()
  for (const line of normalized) {
    if (line._tag === 'import') {
      if (line.room.text !== '.' || starts.size) throw new Error('Import from . before starting Programs')
      const name = line.name.text
      if (imports.has(name)) throw new Error(`Duplicate import ${name}`)
      const entry = Object.hasOwn(here, name) && here[name]
      if (!Native.isEntry(entry)) throw new Error(`Missing native Program ${name}`)
      imports.set(name, entry)
    } else {
      if (line._tag !== 'start' || line.program._tag !== 'program' || line.args.length || line.bindings || !line.alias) {
        throw new Error('Expected a Program start with an explicit alias')
      }
      const entry = imports.get(line.program.text)
      if (!entry) throw new Error(`Not imported: ${line.program.text}`)
      const alias = line.alias.text
      if (starts.has(alias)) throw new Error(`Duplicate start ${alias}`)
      starts.set(alias, entry)
    }
  }
  const catalog = Object.fromEntries(Array.from(starts, ([alias, entry]) => [alias, entry.program]))
  // Keep route diagnostics relative to the file, not to the end of setup.
  const handler = source.slice(split).padStart(source.length)
  return { starts, catalog, handler, scriptKey: JSON.stringify([path, source]) }
}

export function guardScript(directory: string, scriptKey: string, startup?: Schema.Json) {
  mkdirSync(directory, { recursive: true })
  const marker = join(directory, '.script')
  // Keep the original marker for argument-free scripts. A configured job
  // stores code identity and arguments in one atomic write before any setup.
  const configured = startup !== undefined && !Schema.toEquivalence(Schema.Json)(startup,{})
  if (existsSync(marker)) {
    const saved = readFileSync(marker, 'utf8')
    if (saved === scriptKey && !configured) return
    if (configured) {
      const original = JSON.parse(saved)
      if (original?.scriptKey === scriptKey) {
        if (Schema.toEquivalence(Schema.Json)(original.startup,startup)) return
        throw Error('Startup arguments changed for this script. Restore the original arguments or use a fresh job directory.')
      }
    }
    throw new Error('The script changed. Restore the original file and path or use a fresh job directory.')
  } else {
    const entries = readdirSync(directory, { withFileTypes: true })
    if (entries.some(entry => entry.name !== '.script.next' || !entry.isFile())) {
      throw new Error('This directory has no saved script. Use a fresh job directory.')
    }
    const pending = marker + '.next'
    if (entries.length) unlinkSync(pending)
    writeFileSync(pending, configured ? JSON.stringify({scriptKey,startup}) : scriptKey, { flag: 'wx', mode:0o600 })
    renameSync(pending, marker)
  }
}

export function start(directory: string, item: Comment | undefined, services: Services, wrap?: Wrap) {
  const source = readFileSync(new URL('./overnight.fab', import.meta.url), 'utf8')
  const tree = { '/': { 'overnight.fab': source, ...localPrograms(services) } }
  return startScript(directory, item, services, { tree, path: '/overnight.fab', from: '/' }, wrap)
}

export function startScript(directory: string, item: Comment | undefined, observer: Pick<Services, 'observe'>,
  script: Script, wrap: Wrap = (_, store) => store) {
  const plan = prepareScript(script)
  const { catalog } = plan
  const route = compile(plan.handler, catalog)
  const verifier = route.then[0], recipient = route.onError![1]
  if (catalog[route.when[0]] !== Feedback || catalog[route.call[0]] !== Repair ||
      catalog[verifier] !== Checks || catalog[recipient] !== Feedback) throw new Error('Unexpected Overnight Programs')
  return launch(directory, item, observer, plan, {
    when: route.when, verifier, recipient,
    execute: (event, io) => run(route, catalog, event, io),
  }, wrap)
}

type Job = {
  when: Occurrence['source']
  verifier: string
  recipient: string
  execute(event: Occurrence, io: IO): Promise<'done' | 'pending'>
}

type Connected = Effect.Success<ReturnType<Entry['connect']>>

function instanceJournal(directory: string, alias: string) {
  // '~' isn't a name character. Keep A and a distinct even on case-insensitive disks.
  const path = join(directory, 'instances', alias.replace(/[A-Z]/g, c => '~' + c.toLowerCase()))
  return fileJournal(path, { fenced: true })
}

export function connectNative<E extends Entry>(
  directory: string, alias: string, entry: E, ...args: Startup<E['program']>
) {
  return entry.connect(alias, instanceJournal(directory, alias), ...args)
}

// Check transport failures before broad declared schemas such as Json.
const hostFailures = new Set(['OutcomeUnknown','NotAccepted','RequestConflict','ReplyUnreadable'])
export function hostFailure(failure: unknown, id: string): failure is HostFailure {
  return typeof failure === 'object' && failure !== null && !(failure instanceof Error) &&
    'id' in failure && failure.id === id && '_tag' in failure && typeof failure._tag === 'string' && hostFailures.has(failure._tag)
}

export function nativeCaller(selected: Connected, observer: Pick<Services,'observe'>) {
  return async (kind: 'send' | 'lookup', request: Request): Promise<Outcome> => {
    const { id, target: [, operation], input } = request
    const result = await Effect.runPromise(Effect.result(selected.call(kind, id, operation, input)))
    const outcome: Outcome = Result.isSuccess(result) ? { kind: 'success', value: result.success } :
      hostFailure(result.failure,id) ? (kind === 'send' && result.failure._tag === 'NotAccepted'
        ? {kind:'notAccepted'} : {kind:'unknown'}) :
      Schema.is(selected.program.operations[operation]!.error)(result.failure) ? {kind:'failure', error:result.failure} : {kind:'unknown'}
    observer.observe(kind, request, outcome)
    return outcome
  }
}

export function reviewResults(hosts: ReadonlyMap<string,Connected>, verifier: string, recipient: string, statuses: string[]) {
  return Effect.gen(function* () {
    // A stopped host can recover a saved answer but refuse a current output read.
    const outputs = hosts.get(verifier)!.outputs
    if (!('findings' in outputs)) throw new Error('Missing Checks output')
    const findings = yield* outputs.findings.pipe(Effect.catchDefect(error =>
      error instanceof Error && error.message === 'Reopen the notebook before reading'
        ? Effect.succeed(undefined) : Effect.die(error)))
    return { statuses, findings,
      flagged: (yield* hosts.get(recipient)!.log).events.filter(event => event.source[1] === 'flagged').map(e => e.data) }
  })
}

export function launch(directory: string, item: Comment | undefined, observer: Pick<Services, 'observe'>,
  { starts, scriptKey }: ReturnType<typeof prepareScript>, job: Job, wrap: Wrap = (_, store) => store) {
  const { when: [sourceAlias, eventName], verifier, recipient } = job
  guardScript(directory, scriptKey)
  return Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const hosts = new Map<string, Effect.Success<ReturnType<Entry['connect']>>>()
    for (const [alias, entry] of starts) {
      hosts.set(alias, yield* entry.connect(alias, wrap(alias, instanceJournal(directory, alias))))
    }
    const source = hosts.get(sourceAlias)!
    if (item) yield* source.call('send', item.id, 'receive', item)
    const invoke = (kind: 'send' | 'lookup') => async (request: Request): Promise<Outcome> => {
      const selected = hosts.get(request.target[0])
      if (!selected || selected.notebook !== request.notebook) throw new Error('Recipient changed')
      return nativeCaller(selected, observer)(kind, request)
    }
    const io = { ...checkpoints(directory), identify: (key: string) => hosts.get(key)!.notebook,
      send: invoke('send'), lookup: invoke('lookup') }
    const statuses = []
    for (const event of (yield* source.log).events) {
      if (event.source[1] === eventName) statuses.push(yield* Effect.promise(() => job.execute(event, io)))
    }
    return yield* reviewResults(hosts, verifier, recipient, statuses)
  })))
}
