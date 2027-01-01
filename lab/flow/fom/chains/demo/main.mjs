import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { Effect, Schema as S } from 'effect'
import { Program } from '@kalfa/program'
import { open } from '@kalfa/program/lab'
import { memoryJournal } from '@kampus/tea/mem'
import { Notes, NotesLive } from './examples/notes/whole/Notes.ts'
import { CanRead, Load } from './examples/notes/whole/Theme.ts'
import { compile, run } from './lab/flow/fom/fom.ts'

const [file, option] = process.argv.slice(2)
const mix = 'night-drive.wav'
const scan = S.Struct({ path: S.String, change: S.String })
const packet = S.Struct({ ...scan.fields, notes: Notes.outputs.active })
const files = Program.make('Files', { args: {}, events: { scanned: scan }, operations: {}, outputs: {} })
const report = Program.make('MixBrief', {
  args: {}, events: {}, outputs: {}, operations: {
    review: { input: packet, success: packet, error: S.Never },
    all: { input: packet, success: packet, error: S.Never }
  }
})
const catalog = { files, book: Notes, report }
const journal = () => memoryJournal({ fenced: true })
const rows = notes => notes.length ? notes.map(n => `  ${n.id}  ${n.text}`).join('\n') : '  (none)'
const help = `save <feedback>   Add a note for ${mix}
archive <id>      Resolve a note, e.g. archive 7
notes             Show all active notes
export [path]     Simulate a new export, reloading the .fab file
script            Show the current file
help  ·  quit     Notes reset when you quit.`

async function play(book, brief) {
  let change = 0
  const current = () => readFileSync(file, 'utf8')
  const active = () => Effect.runPromise(book.outputs.active)
  async function scanFile(path) {
    const text = current()
    const definition = compile(text, catalog, { path: file, text })
    if (definition.when.join('#') !== 'files#scanned') throw Error('This playground emits only @files#scanned.')
    const id = `export-${++change}`
    let checkpoint
    console.log(`\n@files#scanned   ${path}   ${id}`)
    const result = await run(definition, { source: ['files','scanned'], id, data: { path, change: id } }, {
      identify: alias => alias,
      load: () => checkpoint, save: (_, value) => { checkpoint = structuredClone(value) },
      mapped: () => {},
      async readOutput(binding, output) {
        if (binding !== 'book' || output !== 'active') throw Error(`Unsupported output @${binding}.${output}`)
        const notes = await active()
        console.log(`@book.active     ${notes.length} active`)
        return notes
      },
      async send({ target: [alias, name], id, input }) {
        if (alias !== 'report') throw Error('Only @report accepts calls in this playground.')
        const value = await Effect.runPromise(brief.client(id).operations[name](input))
        return { kind: 'success', value }
      },
      lookup: async () => ({ kind: 'unknown' })
    })
    if (result !== 'done') throw Error(`Export ${id} is still pending.`)
  }
  const once = option === '--once'
  console.log(`fabsh lab · ${file}\n${current().trim()}`)
  try { await scanFile(mix) } catch (error) {
    if (once) throw error
    console.error(error.message, '\nEdit the file, then type export to try again.')
  }
  if (once) return
  console.log(`\n${help}\n`)
  const lines = createInterface({ input: process.stdin, output: process.stdout, prompt: 'mix > ' })
  const prompt = () => { if (process.stdin.isTTY) lines.prompt() }
  prompt()
  for await (const line of lines) {
    const [cmd, ...rest] = line.trim().split(/\s+/)
    const arg = rest.join(' ')
    if (cmd === 'quit' || cmd === 'exit') break
    try {
      if (cmd === 'export') await scanFile(arg || mix)
      else if (cmd === 'notes') console.log(rows(await active()))
      else if (cmd === 'script') console.log(current().trim())
      else if (cmd === 'save' && arg) {
        const note = await Effect.runPromise(book.operations.save({ text: `${mix}: ${arg}` }))
        console.log(`Saved note ${note.id}. Type export to review it.`)
      } else if (cmd === 'archive' && /^\d+$/.test(arg)) {
        const id = Number(arg)
        if (!(await active()).some(n => n.id === id)) throw Error(`Note ${arg} isn't active.`)
        await Effect.runPromise(book.operations.archive({ id }))
        console.log(`Archived note ${id}.`)
      } else if (cmd) console.log(help)
    } catch (error) { console.error(error.message) }
    prompt()
  }
  lines.close()
}

const receive = name => input => Effect.sync(() => {
  console.log(`@report:${name}   received ${input.change} for ${input.path}, notes [${input.notes.map(n => n.id).join(', ')}]`)
  const notes = name === 'all' ? input.notes : input.notes.filter(n => n.text.startsWith(input.path + ':'))
  console.log(rows(notes))
  return { ...input, notes }
})
const live = report.implement(() => Effect.succeed({ outputs: {}, operations: {
  review: receive('review'), all: receive('all')
} }))
const session = Effect.gen(function* () {
  const book = (yield* open(Notes, NotesLive, journal())).client()
  const brief = yield* open(report, live, journal())
  for (const text of [`${mix}: The kick disappears at bar 33.`, 'sunrise.wav: Bring the strings back.', `${mix}: Check the vocal at 2:10.`]) {
    yield* book.operations.save({ text })
  }
  yield* Effect.promise(() => play(book, brief))
})
try {
  await Effect.runPromise(Effect.scoped(session).pipe(
    Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => 'dark')
  ))
} catch (error) { console.error(error.message); process.exitCode = 1 }
