// One action per process. The fixture supplies the current name, caller label and access to A.
import { appendFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { Editor, editor } from './editor.mjs'
import { open } from '@kalfa/program/lab'
import { fileJournal } from '@kampus/tea/node'
import { InvalidNote, Notes, NotesLive } from '../../../../examples/notes/whole/Notes.ts'
import { CanRead, Load } from '../../../../examples/notes/whole/Theme.ts'
import { compile, run } from '../fom.ts'
import { submit, resume } from './submissions.ts'
import { saveText } from './command.mjs'

const [root, action, actor, current, mode, input, trial] = process.argv.slice(2)
const record = (...row) => appendFileSync(join(root, 'activity'), JSON.stringify(row) + '\n')

function* connect(key, program, setup) {
  const store = fileJournal(join(root, key), { fenced: true })
  const host = yield* open(program, setup, store)
    .pipe(Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => 'dark'))
  const log = yield* Effect.promise(() => store.read(JSON.stringify([program.name, 'log']), 0))
  const notebook = JSON.parse(log.entries[0].record).record.state.notebook
  return { notebook, async call(kind, request) {
    record(kind, key, request)
    const client = kind === 'send' ? host.client(request.id) :
      host.recover({ _tag: 'OutcomeUnknown', notebook: request.notebook, id: request.id })
    const result = await Effect.runPromise(Effect.match(client.operations[request.target[1]](request.input), {
      onSuccess: value => ({ kind: 'success', value }),
      onFailure: error => {
        if (error instanceof InvalidNote) return { kind: 'failure', error }
        if (error._tag === 'OutcomeUnknown') return { kind: 'unknown' }
        throw error
      },
    }))
    if (kind === 'send' && program === Notes && mode === 'lost') return { kind: 'unknown' }
    if (kind === 'send' && program === Editor && mode === 'lost-editor') return { kind: 'unknown' }
    return result
  } }
}

async function draft(io) {
  const source = readFileSync(new URL('draft.fab', import.meta.url), 'utf8')
  const catalog = { editor: Editor, mine: Notes }
  const file = join(root, 'draft-' + Buffer.from(actor).toString('base64url'))
  if (action === 'draft') writeFileSync(file, JSON.stringify({
    id: actor, source: ['editor', 'submitted'], data: { id: 'draft-' + actor, text: input },
  }), { flag: 'wx' })
  const state = file + '.json'
  const event = JSON.parse(readFileSync(file, 'utf8'))
  const host = {
    ...io, mapped() {}, load: () => existsSync(state) ? JSON.parse(readFileSync(state, 'utf8')) : undefined,
    save(_, checkpoint) {
      writeFileSync(state + '.next', JSON.stringify(checkpoint))
      renameSync(state + '.next', state)
    },
  }
  if (trial === '--explain') {
    const { record } = await import('../explain/record.ts')
    return record({ path: 'draft.fab', text: source }, catalog, event, host)
  }
  return run(compile(source, catalog), event, host)
}

const result = await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const hosts = new Map()
  for (const key of mode === 'offline' ? ['B'] : ['A', 'B']) {
    const counted = Notes.implement(env => Effect.map(NotesLive(env), live => ({ ...live, operations: {
      ...live.operations, save: Effect.fn(function* (value) {
        record('entered', key, value)
        return yield* live.operations.save(value)
      }),
    } })))
    hosts.set(key, yield* connect(key, Notes, counted))
  }
  hosts.set('editor', yield* connect('editor', Editor, editor))
  const recipients = new Map([...hosts.values()].map(host => [host.notebook, host]))
  const select = name => hosts.get(name === 'mine' ? current : name)
  const check = async request => {
    record('check', request)
    const original = recipients.get(request.notebook)
    if (!original || (mode === 'denied' && original === hosts.get('A'))) return { kind: 'unknown' }
    return original.call('lookup', request)
  }
  const io = {
    identify: name => select(name).notebook,
    send(request) {
      const receiver = select(request.target[0])
      if (receiver.notebook !== request.notebook) throw new Error('Recipient changed before send')
      return receiver.call('send', request)
    },
    lookup: check,
    lookupOriginal: mode === 'legacy' ? undefined : check,
  }
  return yield* Effect.promise(() => {
    switch (action) {
      case 'draft': case 'restore': return draft(io)
      case 'resume': return resume(root, actor, io)
      case 'prompt': case 'exec': return submit(root, actor, saveText(input, action), io)
      default: throw new Error(`Unknown action ${action}`)
    }
  })
})))
console.log(JSON.stringify(result))
