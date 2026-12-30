// Single-writer test adapter. The Lab package has no public event stream or recipient ID yet.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileJournal } from '@kampus/tea/node'
import type { FencedJournal } from '@kampus/tea/persistence'
import { open, type Host } from '@kalfa/program/lab'
import type { Program } from '@kalfa/program'
import { Effect, Predicate, Result, Schema } from 'effect'
import { check, run, type Occurrence, type Outcome, type Request, type Route } from './flow.ts'
import { catalog, checking, Checks, feedback, Feedback, NeedsDecision, loadOvernight, repairing, Repair,
  type Comment, type Finding, type Proposal } from './overnight.ts'

type Services = {
  prepare: (comment: Comment) => Effect.Effect<string, NeedsDecision>
  inspect: (proposal: Proposal) => Effect.Effect<Omit<Finding, 'comment'>>
  observe: (kind: 'send' | 'lookup', request: Request, result: Outcome) => void
}

function checkpoints(directory: string) {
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

function read(journal: ReturnType<typeof fileJournal>, name: string) {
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
        events.push({ id: JSON.stringify([notebook, row.id, index]), source: ['pr', event.name], data: event.data })
      }
    }
    return { notebook, events }
  })
}

function bind<D extends Program.Declaration>(notebook: string, program: D, host: Host<D>) {
  return { notebook, call(kind: 'send' | 'lookup', id: string, name: string, input: unknown) {
    const op = program.operations[name]
    if (!op || !Schema.is(op.input)(input)) throw new Error(`Unexpected input for ${name}`)
    const client = kind === 'send' ? host.client(id) : host.recover({ _tag: 'OutcomeUnknown', notebook, id })
    return client.operations[name]!(input)
  } }
}

// Open the same three Programs on restart. A new comment can arrive before the old one resumes.
export function start(directory: string, item: Comment | undefined, services: Services, route: Route = loadOvernight(),
  wrap: (alias: string, store: FencedJournal) => FencedJournal = (_, store) => store) {
  check(route, catalog)
  mkdirSync(directory, { recursive: true })
  return Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const store = (alias: string) => wrap(alias, fileJournal(join(directory, alias), { fenced: true }))
    const pr = store('pr'), repairs = store('repair'), checks = store('checks')
    const source = yield* open(Feedback, feedback, pr)
    const worker = yield* open(Repair, repairing(services.prepare), repairs)
    const verifier = yield* open(Checks, checking(services.inspect), checks)
    if (item) yield* source.client(item.id).operations.receive(item)
    const stream = yield* read(pr, Feedback.name)
    const hosts = new Map([
      ['pr', bind(stream.notebook, Feedback, source)],
      ['repair', bind((yield* read(repairs, Repair.name)).notebook, Repair, worker)],
      ['checks', bind((yield* read(checks, Checks.name)).notebook, Checks, verifier)],
    ])
    const invoke = (kind: 'send' | 'lookup') => async (request: Request): Promise<Outcome> => {
      const { id, notebook, target: [alias, operation], input } = request
      const selected = hosts.get(alias)
      if (!selected || selected.notebook !== notebook) throw new Error('Recipient changed')
      const result = await Effect.runPromise(Effect.result(selected.call(kind, id, operation, input)))
      const outcome: Outcome = Result.isSuccess(result) ? { kind: 'success', value: result.success } :
        result.failure instanceof NeedsDecision ? { kind: 'failure', error: result.failure } :
        kind === 'send' && Predicate.isTagged(result.failure, 'NotAccepted') ? { kind: 'notAccepted' } : { kind: 'unknown' }
      services.observe(kind, request, outcome)
      return outcome
    }
    const io = { ...checkpoints(directory), identify: (key: string) => hosts.get(key)!.notebook,
      send: invoke('send'), lookup: invoke('lookup') }
    const statuses = []
    for (const event of stream.events) {
      if (event.source[1] === 'commented') statuses.push(yield* Effect.promise(() => run(route, catalog, event, io)))
    }
    // A stopped host can recover a saved answer but refuse a current output read.
    // The packed Lab host reports this one condition as a defect, not a typed error.
    const findings = yield* verifier.client().outputs.findings.pipe(Effect.catchDefect(error =>
      error instanceof Error && error.message === 'Reopen the notebook before reading'
        ? Effect.succeed(undefined) : Effect.die(error)))
    return { statuses, findings,
      flagged: (yield* read(pr, Feedback.name)).events.filter(event => event.source[1] === 'flagged').map(e => e.data) }
  })))
}
