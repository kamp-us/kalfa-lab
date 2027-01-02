import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, parse } from 'node:path'
import { read } from '@kalfa/fabsh'
import { Effect, Schema, Scope } from 'effect'
import { stream } from '../../host.ts'
import { delivery } from './delivery.mjs'
import { calls } from './calls.mjs'
import { connections } from './connections.mjs'
import { Inbox, liveInbox } from '../listeners/inbox.mjs'
import { open } from '@kalfa/program/lab'
import { room, supplied } from '../demo/room.mjs'
import { PendingDelivery, prepare, dispatcher } from '../demo/session.mjs'
import { journal, notebook } from '../composition/programs.mjs'
import { Watch } from '../composition/plan.mjs'
import { scan as presentChange } from '../watch/scan.mjs'
import { InvalidBinding } from '../engine.ts'

const error = (message, offset) => ({kind:'error', message, ...(offset === undefined ? {} : {column:offset+1})})
function store(path, value) {
  writeFileSync(path+'.next',JSON.stringify(value),{mode:0o600})
  renameSync(path+'.next',path)
}
const load = path => JSON.parse(readFileSync(path,'utf8'))

// Keep existing Save and Search replies for scripts that pipe this client.
const present = {
  success(book,operation,value) {
    if (operation === 'save') return {kind:'saved',book,...value}
    if (operation === 'search') return {kind:'found',book,notes:value}
  },
  failure(book,operation,error) {
    if (operation === 'save' && error._tag === 'InvalidNote') return {kind:'refused',error:error._tag}
  },
}

// The room owns the open clients and the running script. Closing a prompt
// only closes its connection to this room. No example data is inserted.
export function live(dir, path) {
  return Effect.gen(function* () {
    const scope = yield* Effect.scope
    const run = effect => Effect.runPromise(effect.pipe(Effect.provideService(Scope.Scope,scope)))
    const {connect, declarations} = room(dir)
    const books = new Map()
    for (const name of Object.keys(supplied)) books.set(name,yield* notebook(dir,name))
    const mounts = new Map([...books].map(([name,host]) => [name,{
      host,program:supplied[name],present,log:stream(journal(dir,name),name,supplied[name].name),
    }]))
    const inbox = journal(dir,'inbox')
    const host = yield* open(Inbox,liveInbox(),inbox)
    const log = stream(inbox,'inbox',Inbox.name)
    const {notebook:id} = yield* log
    mounts.set('inbox',{program:Inbox,log,host:{...host,identity:{notebook:id}}})
    const direct = calls(dir,mounts)
    const shared = connections(dir,mounts)
    yield* Effect.promise(shared.catchUp)
    const definition = join(dir,'job.json'), history = join(dir,'progress.json')
    const reports = []
    let job

    async function launch({file, caller, members}, reopening = false) {
      const {choices, plan} = prepare(file, parse(file.path).name, caller, declarations)
      // This prompt has one source of simulated events: Watch. Don't silently
      // start an inert file or claim the sample verifier handles real work.
      const watches = plan.starts.filter(start => start.program === Watch)
      const handled = watches.some(({alias}) =>
        plan.definitions.some(({when}) => when[0] === alias && when[1] === 'scanned'))
      if (!handled) throw Error('This room needs a handler for a Watch scanned event')
      if (plan.forward && plan.forward.event !== 'reported') throw Error('This room forwards reported events only')
      if (members && !existsSync(history)) throw Error('Missing delivery progress for this job.')
      const states = new Map(existsSync(history) ? load(history) : [])
      const opened = await run(plan.launch(connect))
      const progress = {
        load:key => structuredClone(states.get(key)),
        save(key,state) {
          const next = new Map(states).set(key,structuredClone(state))
          store(history,[...next])
          states.set(key,next.get(key))
        },
      }
      const listener = await run(delivery(dir, progress))
      // The job owns its local instances. Don't silently take a replacement
      // with an empty log for a source with no outstanding deliveries.
      const local = [...opened.hosts].map(([alias,host]) => [alias,host.notebook])
      const actual = {local,listener:listener.notebook}
      if (members && JSON.stringify(members) !== JSON.stringify(actual)) {
        throw Error('Missing history: restore the original job instances and listener before reopening.')
      }
      const recorded = new Set()
      for (const host of opened.hosts.values()) {
        const {events} = await Effect.runPromise(host.log)
        for (const event of events) {
          recorded.add(event.id)
          if (!members && !states.has(JSON.stringify(['delivered',event.id]))) {
            throw Error('Unconfirmed event from an older job. Cannot safely repeat delivery.')
          }
        }
      }
      for (const key of states.keys()) {
        const [kind,id] = JSON.parse(key)
        if (!recorded.has(kind === 'forward' || kind === 'delivered' ? id : kind)) {
          throw Error('Missing history for a saved event. Restore the original job journals.')
        }
      }
      if (!members) {
        if (!existsSync(history)) store(history,[])
        if (reopening) store(definition,{file,caller,members:actual})
      }
      const dispatch = dispatcher(plan,opened,alias => books.get(choices.get(alias))?.client(),{
        progress,
        async publish(name, data, id) {
          await listener.receive(id,data)
          reports.push(data)
        },
      })
      const [start] = read(caller,'script').nodes
      const forward = plan.forward && {
        name:plan.forward.event, log:opened.hosts.get(plan.forward.binding).log,
      }
      return {alias:start.alias.text, forward, choices, watches:watches.map(({alias}) => opened.hosts.get(alias)), dispatch, members:actual}
    }
    if (existsSync(definition)) {
      job = yield* Effect.promise(() => launch(load(definition),true))
      // A waiting call with no receipt is still unconfirmed. Keep the room
      // available for direct commands but don't let a new scan overtake it.
      yield* Effect.promise(() => job.dispatch().catch(cause => {
        if (!(cause instanceof PendingDelivery)) throw cause
        console.error(`${cause.message}. No retry sent.`)
      }))
    }

    async function start(text,node) {
      if (job) return error('This room already has a running script. Use a fresh room for another start.')
      if (mounts.has(node.alias?.text)) return error(`@${node.alias.text} is already in use`,node.alias.range.start)
      const spec = {file:{path, text:readFileSync(path,'utf8')}, caller:text}
      let running
      try { running = await launch(spec) }
      catch (cause) {
        if (cause instanceof InvalidBinding) return error(cause.message,cause.offset)
        throw cause
      }
      store(definition,{...spec,members:running.members})
      job = running
      return {kind:'started',alias:node.alias.text,book:[...job.choices.values()][0]}
    }

    async function scan(path) {
      if (!job) return error('Start the script before simulating a scan.')
      await job.dispatch()
      const change = randomUUID()
      reports.length = 0
      for (const watch of job.watches) {
        const event = await presentChange(watch,{path,change})
        if (event) await job.dispatch(event)
      }
      return {kind:'scan',reports:reports.slice()}
    }

    async function eventHistory(node) {
      if (node._tag !== 'eventReference') return error('Expected @name#event for history.')
      const actor = node.actor.text, name = node.event.text
      const mount = mounts.get(actor)
      const source = mount && Object.hasOwn(mount.program.events,name) ? mount.log
        : actor === job?.alias && job.forward?.name === name ? job.forward.log : undefined
      if (!source) return error(`No public event @${actor}#${name}.`,node.event.range.start)
      const {events} = await Effect.runPromise(source)
      return {kind:'history',actor,name,events:events.filter(e => e.source[1] === name).map(({id,data}) => ({id,data}))}
    }

    async function output(node) {
      const actor = node.actor.text, name = node.output.text
      const mount = mounts.get(actor)
      if (!mount || !Object.hasOwn(mount.program.outputs,name)) {
        return error(`No public output @${actor}.${name}.`,node.output.range.start)
      }
      const value = await Effect.runPromise(mount.host.client().outputs[name])
      return {kind:'output',actor,name,value:Schema.encodeUnknownSync(Schema.toCodecJson(mount.program.outputs[name]))(value)}
    }

    return async request => {
      if (request?.op === 'answers') return direct.check(request.all === true)
      if (request?.op === 'scan' && typeof request.path === 'string') return scan(request.path)
      if (!['line','history'].includes(request?.op) || typeof request.text !== 'string' || /[\r\n]/.test(request.text)) return error('Expected one line')
      const {text} = request
      if (request.op === 'line') {
        const command = /^\s*(on|disconnect)\s+@/.exec(text)?.[1]
        if (command === 'on') return shared.add(text)
        if (command === 'disconnect') return shared.remove(text.replace('disconnect','on'))
      }
      const {nodes, faults} = read(text,'prompt')
      if (faults.length) return error(faults[0].explanation, faults[0].range.start)
      if (nodes.length !== 1) return error('Expected one command')
      const [node] = nodes
      if (request.op === 'history') return eventHistory(node)
      if (node._tag === 'output') return output(node)
      if (node._tag === 'eventReference') return error(`To read earlier events, use ./fabsh --history DIR '${text.trim()}'.`)
      if (node._tag === 'start') return start(text,node)
      if (node._tag === 'input') {
        const result = await direct.submit(node)
        if (result.kind !== 'error') await shared.catchUp()
        return result
      }
      return error('Expected a script start, operation, output read or event connection.')
    }
  })
}
