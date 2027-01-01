import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Schema as S } from 'effect'
import { Program, State } from '@kalfa/program'
import { open } from '@kalfa/program/lab'
import { fileJournal } from '@kampus/tea/node'
import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import { compile, run as execute } from '../fom.ts'
import { location } from '../name-error.ts'

// As in chains/demo: the host simulates Files. Here it also supplies a frozen
// active output per scan so arbitrary notebook IDs can be exercised.
const scan = S.Struct({ path: S.String, change: S.String })
const active = S.Array(S.Struct({ id: S.Int, text: S.String }))
const packet = S.Struct({ ...scan.fields, notes: active })
const summary = S.Struct({ ...scan.fields, ids: S.Array(S.Int) })
const Brief = Program.make('Brief', {
  args: {}, outputs: {}, events: { reported: summary },
  operations: { review: { input: packet, success: packet, error: S.Never } },
})
const catalog = { files: { events: { scanned: scan } }, book: { outputs: { active } }, report: Brief }
const handler = `on @files#scanned (
  -> { path: .path, change: .change, notes: @book.active }
  -> @report:review
)`
const declaration = 'events reported @report#reported\n'
const badEvent = Diagnostic.make('mix/unknown-event', {
  explain: 'This experiment forwards one named event from the review receiver.',
})

const unsupportedName = Diagnostic.make('mix/unsupported-name', {
  explain: 'This local example only forwards an event under its original name.',
})
const missingBinding = Diagnostic.make('mix/unknown-binding', {
  explain: 'Only @report can provide this example’s reported event.',
})

// Not a language extension: one optional, same-name export from @report.
// Blank the line instead of moving the mapped handler's source locations.
export function plan(text) {
  const file = { path: 'mix.fab', text }
  const line = /^([ \t]*events[ \t]+(\w+)[ \t]+)(@\w+#\w+)[ \t]*$/m.exec(text)
  let route
  if (line) {
    const [, prefix, name, source] = line
    const [binding, event] = source.slice(1).split('#')
    function reject(reason, offset, message) {
      throw Object.assign(new Error(message), { diagnostic: Diagnostic.carry(reason, {
        message, location: location(file, line.index + offset), hint: declaration.trim(),
      }) })
    }
    if (binding !== 'report') reject(missingBinding, prefix.length, `Unknown source @${binding}`)
    if (!Object.hasOwn(Brief.events, event)) reject(badEvent, prefix.length, `Unknown event ${source}`)
    if (name !== event) reject(unsupportedName, prefix.trimEnd().length - name.length,
      `This example cannot rename ${source} to ${name}`)
    route = { binding, event, name }
    text = text.replace(line[0], ' '.repeat(line[0].length))
  }
  return { route, definition: compile(text, catalog, file) }
}

const liveBrief = inputs => Brief.implement(({ emit }) => Effect.succeed({
  outputs: {}, operations: {
    review: Effect.fn(function* (input) {
      inputs.push(structuredClone(input))
      const { path, change } = input
      const notes = input.notes.filter(row => row.text.startsWith(path + ':'))
      yield* emit('reported', { path, change, ids: notes.map(row => row.id) })
      return { path, change, notes }
    }),
  },
}))

// Accept JSON rather than projecting the expected fields at the listener.
const entries = S.Array(S.Json)
const Listener = Program.make('Listener', {
  args: {}, events: {}, outputs: { entries },
  operations: { receive: { input: S.Json, success: S.Boolean, error: S.Never } },
})
const liveListener = Listener.implement(Effect.fn(function* () {
  const { inbox } = yield* State.Struct({ inbox: State.make(entries, []) })
  return { outputs: { entries: inbox.get }, operations: {
    receive: event => inbox.update(all => [...all, event]).pipe(Effect.as(true)),
  } }
}))

// Trusted, sequential, successful calls only. Read the committed event envelopes
// from Brief's journal, not the private return value (see lab/history/facts.mjs).
async function emissions(journal) {
  const page = await journal.read(JSON.stringify([Brief.name, 'log']), 0)
  if (page._tag !== 'read') throw Error('Cannot read Brief journal')
  return page.entries.flatMap(entry => {
    const { record } = JSON.parse(entry.record)
    if (record._tag !== 'message' || record.msg._tag !== 'step_ok') return []
    return record.msg.value.events.map(({ _tag, ...event }) => {
      if (_tag !== 'event') throw Error('Unexpected Brief envelope')
      return event
    })
  })
}

// Local single-writer relay, not a crash-safe outbox. Only the public file feeds
// the listener. Both cursors are durable at completed-step boundaries.
async function connect(dir, source, steps, observe) {
  const read = key => JSON.parse(readFileSync(join(dir, key), 'utf8'))
  const write = (key, value) => writeFileSync(join(dir, key), JSON.stringify(value))
  const state = read('private')
  const { definition, route } = plan(source)
  const journal = fileJournal(join(dir, 'brief'), { fenced: true })
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const brief = yield* open(Brief, liveBrief(state.inputs), journal)
    const listener = (yield* open(Listener, liveListener, fileJournal(join(dir, 'listener'), { fenced: true }))).client()
    yield* Effect.promise(async () => {
      async function publish() {
        const emitted = await emissions(journal)
        const history = read('public')
        for (const event of emitted.slice(state.published)) {
          if (route?.binding === 'report' && route.event === event.name) history.push({ ...event, name: route.name })
        }
        if (state.published !== emitted.length) write('public', history)
        state.published = emitted.length
        for (const event of read('public').slice(state.delivered)) {
          await Effect.runPromise(listener.operations.receive(event))
          state.delivered++
        }
      }
      async function processScan(occurrence, notes) {
        const status = await execute(definition, occurrence, {
          identify: alias => alias, mapped() {},
          load: id => state.checkpoints.find(row => row.id === id)?.value,
          save(id, value) {
            state.checkpoints = state.checkpoints.filter(row => row.id !== id)
            state.checkpoints.push({ id, value: structuredClone(value) })
            write('private', state)
          },
          async readOutput(alias, name) {
            state.reads++
            if (alias !== 'book' || name !== 'active') throw Error('Unknown output')
            return notes
          },
          async send({ target: [alias, name], id, input }) {
            state.sends++
            if (alias !== 'report') throw Error('Unknown target')
            const value = await Effect.runPromise(brief.client(id).operations[name](input))
            state.replies.push(value)
            return { kind: 'success', value }
          },
          lookup: async () => ({ kind: 'unknown' }),
        })
        if (status !== 'done') throw Error('Expected a completed scan')
      }
      for (const step of steps) {
        if (step.op === 'export') {
          const { path, change, notes } = step
          const occurrence = { source: ['files', 'scanned'], id: change, data: { path, change } }
          state.scans.push(occurrence)
          await processScan(occurrence, notes)
        } else if (step.op === 'restart') {
          // Redeliver completed scans to the reopened runner with no Notes access.
          for (const occurrence of state.scans) await processScan(occurrence)
        }
        if (step.op !== 'inspect') {
          await publish()
          write('private', state)
        }
        const { inputs, replies, reads, sends } = state
        observe(structuredClone({ inputs, replies, emitted: await emissions(journal), history: read('public'),
          received: await Effect.runPromise(listener.outputs.entries), reads, sends }))
      }
    })
  })))
}

export function initialize(dir) {
  writeFileSync(join(dir, 'private'), JSON.stringify({ inputs: [], replies: [], reads: 0, sends: 0,
    scans: [], checkpoints: [], published: 0, delivered: 0 }), {flag:'wx'})
  writeFileSync(join(dir, 'public'), '[]', {flag:'wx'})
}

export const session = (dir, forward, steps, observe) =>
  connect(dir, (forward ? declaration : '') + handler, steps, observe)

export async function run({ forward, steps }) {
  const dir = mkdtempSync(join(process.cwd(), '.visibility-'))
  try {
    initialize(dir)
    const snapshots = []
    let start = 0
    for (let i = 0; i <= steps.length; i++) {
      if (i !== steps.length && steps[i].op !== 'restart') continue
      // Closing the scope disconnects both Programs before the next connection.
      await session(dir, forward, steps.slice(start, i), s => snapshots.push(s))
      start = i
    }
    return snapshots
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
