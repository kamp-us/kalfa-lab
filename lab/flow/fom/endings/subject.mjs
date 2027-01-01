import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { isDeepStrictEqual } from 'node:util'
import { Effect, Schema as S } from 'effect'
import { Program, State } from '@kalfa/program'
import { open } from '@kalfa/program/lab'
import { fileJournal } from '@kampus/tea/node'
import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import { location } from '../name-error.ts'
import { compile, run as execute } from '../fom.ts'

const mismatch = Diagnostic.make('fom/ending-mismatch', {
  explain: 'Use ! at both the declaration and emission of a final event, or at neither.',
  relatedLocations: S.Struct({ declaration: Diagnostic.RelatedLocation }),
})
const catalog = {
  pr: { events: { commented: S.Struct({ id: S.String, body: S.String }) } },
  self: { operations: { received: { input: S.Struct({ commentId: S.String }), success: S.Boolean, error: S.Never } } },
}

// Only this experiment's syntax. Preserve the actual map, not an expected payload.
function plan(text) {
  const match = /^\s*events\s+(received!?)\s+\{ commentId \}\s+(on @pr#commented)\s+(-> \{ commentId: \.id \})\s+->\s+#(received!?)\s*$/d.exec(text)
  if (!match) throw Error('Unsupported Overnight fragment')
  const [, declaration, trigger, map, emission] = match
  if (declaration !== emission) {
    const file = { path: 'overnight.fab', text }
    const message = `#${emission} does not match ${declaration}`
    throw Object.assign(Error(message), { diagnostic: Diagnostic.carry(mismatch, {
      message, hint: `Emit #${declaration} here.`, location: location(file, match.indices[4][0] - 1),
      relatedLocations: { declaration: { message: `Declared ${declaration}`, location: location(file, match.indices[1][0]) } },
    }) })
  }
  const name = emission.replace(/!$/, '')
  return { final: declaration.endsWith('!'), definition: compile(`${trigger} ( ${map} -> @self:${name} )`, catalog) }
}

const entries = S.Array(S.Json)
const record = { input: S.Json, success: S.Boolean, error: S.Never }
function recorder(name, operations, handlers) {
  const program = Program.make(name, {
    args: {}, events: {}, outputs: { entries }, operations,
  })
  const setup = program.implement(Effect.fn(function* () {
    const { inbox } = yield* State.Struct({ inbox: State.make(entries, []) })
    const add = input => inbox.update(all => [...all, input]).pipe(Effect.as(true))
    return { outputs: { entries: inbox.get }, operations: handlers(add) }
  }))
  const journal = dir => fileJournal(join(dir, name), { fenced: true })
  return {
    connect: dir => open(program, setup, journal(dir)),
    // Read the committed cell directly, without booting a machine on inspection.
    async disk(dir) {
      const page = await journal(dir).read(JSON.stringify([name, 'log']), 0)
      if (page._tag !== 'read') throw Error(`Cannot inspect ${name}`)
      const records = page.entries.map(entry => JSON.parse(entry.record))
      let inbox = []
      for (const { record } of records) {
        if (record._tag === 'message' && record.msg._tag === 'step_ok') {
          inbox = record.msg.value.writes[JSON.stringify(['inbox'])]
          if (!Array.isArray(inbox)) throw Error(`Missing committed inbox for ${name}`)
        }
      }
      return { inbox, records }
    },
  }
}
const Audit = recorder('Audit', {receive: record}, add => ({receive: add}))
// The parent issues one durable launch instruction. The test host executes it;
// there is no native Lab process supervisor here.
const Parent = recorder('Parent', {launch: record, ping: record}, add => ({
  launch: source => add({start: 'Overnight', source}), ping: add,
}))

const load = dir => JSON.parse(readFileSync(join(dir, 'sender'), 'utf8'))
function commit(dir, state) {
  const next = join(dir, 'next')
  writeFileSync(next, JSON.stringify(state))
  renameSync(next, join(dir, 'sender'))
}
const append = (dir, key, value) => appendFileSync(join(dir, key), JSON.stringify(value) + '\n')
const rows = (dir, key) => readFileSync(join(dir, key), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))

async function attempt(dir, script, { id, body }) {
  const state = load(dir)
  append(dir, 'trace', { attempt: id, priorEnding: state.ending })
  if (state.ending) return false
  append(dir, 'trace', { entered: id })
  const occurrence = { source: ['pr', 'commented'], id, data: { id, body } }
  const result = await execute(script.definition, occurrence, {
    identify: alias => alias, load() {}, save() {}, mapped() {},
    async send({ target: [, name], input }) {
      const event = { name, data: input }
      state.events.push(event)
      if (script.final) state.ending = event
      commit(dir, state)
      return { kind: 'success', value: true }
    },
  })
  if (result !== 'done') throw Error('Incomplete emission')
  return true
}

async function deliver(dir, audit, invocation, event) {
  append(dir, 'trace', { invocation, event })
  await Effect.runPromise(audit.client(invocation).operations.receive(event))
}

async function flush(dir, audit, cut) {
  const state = load(dir)
  while (state.confirmed < state.events.length) {
    const invocation = `received:${state.confirmed}`
    const event = state.events[state.confirmed]
    await deliver(dir, audit, invocation, event)
    if (cut === 'audited') process.exit(72)
    state.confirmed++
    commit(dir, state)
  }
}

async function inspect(dir, exit, clients) {
  const sender = load(dir)
  const trace = rows(dir, 'trace')
  const audit = await Audit.disk(dir)
  const parent = await Parent.disk(dir)
  if (clients) {
    for (const [client, disk] of [[clients.audit, audit], [clients.parent, parent]]) {
      const live = await Effect.runPromise(client.client().outputs.entries)
      if (!isDeepStrictEqual(live, disk.inbox)) throw Error('Journal and live output disagree')
    }
  }
  const snapshot = {
    handled: trace.flatMap(row => 'entered' in row ? [row.entered] : []),
    events: sender.events, ending: sender.ending, audit: audit.inbox, parent: parent.inbox.slice(1), exit,
  }
  append(dir, 'observations', { snapshot, sender, trace, audit: audit.records, parent: parent.records, launch: parent.inbox[0] })
}

// A restart always begins a new scope, even on a clean stop.
export async function batch(dir, source, steps) {
  for (let start = 0; start < steps.length;) {
    let end = start + 1
    while (end < steps.length && steps[end].op !== 'restart') end++
    await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const parent = yield* Parent.connect(dir)
      if (source !== null) {
        yield* parent.client('start').operations.launch(source)
        source = null
      }
      const [launch] = yield* parent.client().outputs.entries
      if (launch?.start !== 'Overnight') throw Error('Missing parent launch')
      const script = plan(launch.source)
      const audit = yield* Audit.connect(dir)
      yield* Effect.promise(async () => {
        for (const step of steps.slice(start, end)) {
          switch (step.op) {
            case 'race': case 'comment': {
              const ready = step.op === 'comment' ? [step] : [step.second, step.first].map(id => ({ id, body: '' }))
              append(dir, 'trace', { ready: ready.map(item => item.id) })
              let admitted = false
              for (const candidate of ready.reverse()) {
                if (await attempt(dir, script, candidate)) admitted = true
              }
              if (admitted) {
                if (step.cut === 'saved') process.exit(71)
                await flush(dir, audit, step.cut)
              }
              break
            }
            case 'restart': await flush(dir, audit); break
            case 'parent': await Effect.runPromise(parent.client().operations.ping(step.id)); break
            case 'inspect': break
            default: throw Error('Unknown step')
          }
          await inspect(dir, null, { audit, parent })
        }
      })
    })))
    start = end
  }
}

export async function observe({ source, steps }) {
  plan(source) // reject before allocating storage or starting a worker
  const dir = mkdtempSync(join(tmpdir(), 'ending-'))
  try {
    commit(dir, { events: [], ending: null, confirmed: 0 })
    for (const key of ['trace', 'observations']) writeFileSync(join(dir, key), '')
    let start = 0
    for (const [i, step] of steps.entries()) {
      if (!step.cut) continue
      const child = spawnSync(process.execPath, [join(import.meta.dirname, 'worker.mjs')], {
        input: JSON.stringify({ dir, source, steps: steps.slice(start, i + 1) }), encoding: 'utf8', timeout: 30000,
      })
      if (child.error) throw child.error
      if (![71, 72].includes(child.status)) throw Error(`Worker exit ${child.status}: ${child.stderr}`)
      await inspect(dir, child.status)
      source = null // Recovery must read the parent's saved launch.
      start = i + 1
    }
    await batch(dir, source, steps.slice(start))
    return rows(dir, 'observations')
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

export async function run(input) {
  return (await observe(input)).map(row => row.snapshot)
}
