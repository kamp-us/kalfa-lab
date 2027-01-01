import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, parse } from 'node:path'
import { read } from '@kalfa/fabsh'
import { Effect, Result, Scope } from 'effect'
import { open } from '@kalfa/program/lab'
import { InvalidNote } from '../../../../examples/notes/whole/Notes.ts'
import { room, supplied } from '../demo/room.mjs'
import { prepare, dispatcher } from '../demo/session.mjs'
import { journal, Listener, liveListener, notebook } from '../composition/programs.mjs'
import { Watch } from '../composition/plan.mjs'
import { InvalidBinding } from '../engine.ts'

const error = (message, offset) => ({kind:'error', message, ...(offset === undefined ? {} : {column:offset+1})})
function store(path, value) {
  writeFileSync(path+'.next',JSON.stringify(value),{mode:0o600})
  renameSync(path+'.next',path)
}
const load = path => JSON.parse(readFileSync(path,'utf8'))

// The room owns the open clients and the running script. Closing a prompt
// only closes its connection to this room. No example data is inserted.
export function live(dir, path) {
  return Effect.gen(function* () {
    const scope = yield* Effect.scope
    const run = effect => Effect.runPromise(effect.pipe(Effect.provideService(Scope.Scope,scope)))
    const {connect, declarations} = room(dir)
    const books = new Map()
    for (const name of Object.keys(supplied)) books.set(name,(yield* notebook(dir,name)).client())
    const definition = join(dir,'job.json'), history = join(dir,'progress.json')
    const reports = []
    let job

    async function launch({file, caller}) {
      const {choices, plan} = prepare(file, parse(file.path).name, caller, declarations)
      // This prompt has one source of simulated events: Watch. Don't silently
      // start an inert file or claim the sample verifier handles real work.
      const watches = plan.starts.filter(start => start.program === Watch &&
        plan.definitions.some(({when}) => when[0] === start.alias && when[1] === 'scanned'))
      if (!watches.length) throw Error('This room needs a handler for a Watch scanned event')
      if (plan.forward && plan.forward.event !== 'reported') throw Error('This room forwards reported events only')
      const states = new Map(existsSync(history) ? load(history) : [])
      const opened = await run(plan.launch(connect))
      const listener = (await run(open(Listener, liveListener(dir), journal(dir,'listener')))).client()
      const dispatch = dispatcher(plan,opened,alias => books.get(choices.get(alias)),{
        progress:{load:key => structuredClone(states.get(key)), save(key, state) {
          states.set(key, structuredClone(state))
          store(history,[...states])
        }},
        async publish(name, data) {
          await Effect.runPromise(listener.operations.receive(data))
          reports.push(data)
        },
      })
      return {choices, watches, dispatch}
    }
    if (existsSync(definition)) job = yield* Effect.promise(() => launch(load(definition)))

    async function start(text,node) {
      if (job) return error('This room already has a running script. Use a fresh room for another start.')
      if (books.has(node.alias?.text)) return error(`@${node.alias.text} is already in use`,node.alias.range.start)
      const spec = {file:{path, text:readFileSync(path,'utf8')}, caller:text}
      let running
      try { running = await launch(spec) }
      catch (cause) {
        if (cause instanceof InvalidBinding) return error(cause.message,cause.offset)
        throw cause
      }
      store(definition,spec)
      job = running
      return {kind:'started',alias:node.alias.text,book:[...job.choices.values()][0]}
    }

    async function call({actor,input,args}) {
      const book = actor.text, client = books.get(book)
      if (!client) return error(`Unknown notebook @${book}`, actor.range.start)
      const [arg] = args
      if (!['save','search'].includes(input.text) || args.length !== 1 || arg.name.text !== 'text' ||
          !['word','quoted'].includes(arg.value._tag)) return error(`Use @${book}:save or @${book}:search with --text`,input.range.start)
      const result = await Effect.runPromise(Effect.result(client.operations[input.text]({text:arg.value.text})))
      if (Result.isFailure(result)) {
        if (result.failure instanceof InvalidNote) return {kind:'refused',error:'InvalidNote'}
        return error(`No confirmed answer: ${result.failure._tag}. This room does not retry the command.`)
      }
      return input.text === 'save' ? {kind:'saved',book,...result.success} : {kind:'found',book,notes:result.success}
    }

    async function scan(path) {
      if (!job) return error('Start the script before simulating a scan.')
      const change = randomUUID()
      reports.length = 0
      for (const {args,alias} of job.watches) {
        const prefix = args.path+'/'
        const name = path.slice(prefix.length)
        if (!path.startsWith(prefix) || !name || name === '.' || name === '..' || name.includes('/')) continue
        await job.dispatch({id:JSON.stringify([alias,change]), source:[alias,'scanned'], data:{path,change}})
      }
      return {kind:'scan',reports:reports.slice()}
    }

    return async request => {
      if (request?.op === 'scan' && typeof request.path === 'string') return scan(request.path)
      if (request?.op !== 'line' || typeof request.text !== 'string' || /[\r\n]/.test(request.text)) return error('Expected one line')
      const {text} = request
      const {nodes, faults} = read(text,'prompt')
      if (faults.length) return error(faults[0].explanation, faults[0].range.start)
      if (nodes.length !== 1) return error('Expected one command')
      const [node] = nodes
      if (node._tag === 'start') return start(text,node)
      if (node._tag === 'input') return call(node)
      return error('This room accepts a script start or a notebook call.')
    }
  })
}
