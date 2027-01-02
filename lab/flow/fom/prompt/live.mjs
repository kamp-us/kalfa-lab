import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { join, parse, relative } from 'node:path'
import { formatLocation } from '@kalfa/diagnostics/Diagnostic'
import { mount } from '../demo/main.mjs'
import { readJob, rejectQuestion } from '../script.ts'
import { childrenOf, operationJob } from './operation.mjs'
import { deliveryProgress, membership, store, load } from './progress.mjs'
import { read } from '@kalfa/fabsh'
import { Effect, Exit, Schema, Scope } from 'effect'
import { stream } from '../../host.ts'
import { delivery } from './delivery.mjs'
import { calls } from './calls.mjs'
import { questions } from './questions.mjs'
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
    const localRoom = room(dir)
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
    // A public operation is callable, but doesn't expose the child's
    // outputs, history or subscription routes to other room clients.
    const callable = new Map(mounts)
    const direct = calls(dir,callable)
    const shared = connections(dir,mounts)
    yield* Effect.promise(shared.catchUp)
    const definition = join(dir,'job.json')
    const reports = []
    let job

    async function launch({file, caller, members}, reopening = false, open = run) {
      const root = realpathSync(process.env.FABSH_LAB_ROOT ?? join(import.meta.dirname,'../../../..'))
      const source = {...file,path:relative(root,file.path)}
      const script = readJob(source)
      if (script.kind === 'operation') {
        if (reopening && !members) throw Error('Missing history for a saved operation.')
        const {children} = mount(root,file.path,dir)
        if (!children) throw Error('This room has no child scripts for a grouped operation.')
        return open(operationJob(dir,script,parse(file.path).name,caller,children,members))
      }
      // Keep existing Watch rooms independent of the offered file on reopen.
      const loaded = script.exposure || script.questions.length ? mount(root,file.path,dir) : undefined
      if (loaded?.play) throw Error('The CI sample schedule is not a prompt room.')
      const children = childrenOf(dir,script,loaded?.children,members)
      // Preserve lazy script declarations. Don't load Repair just to copy the catalog.
      const declarations = Object.create(null,Object.getOwnPropertyDescriptors(loaded?.declarations ?? localRoom.declarations))
      Object.assign(declarations,children.declarations)
      const {choices, plan} = prepare(source, parse(file.path).name, caller, declarations,script)
      const local = loaded?.room() ?? localRoom
      const connect = children.prepare(plan.starts,local.prepare?.(plan.starts) ?? local.connect)
      const watches = plan.starts.filter(start => start.program === Watch)
      const handled = watches.some(({alias}) =>
        plan.definitions.some(({when}) => when[0] === alias && when[1] === 'scanned'))
      if (!handled && !script.exposure) throw Error('This room needs a handler for a Watch scanned event')
      const fromChild = plan.forward && plan.starts.some(start => start.alias === plan.forward.binding &&
        Object.hasOwn(children.declarations,start.name))
      if (plan.forward && !fromChild && plan.forward.event !== 'reported') throw Error('This room forwards reported events only')
      const [question] = plan.questions
      let matches
      if (question) {
        if (plan.questions.length !== 1 || !local.matchQuestion) {
          rejectQuestion(source,plan.questions[1]?.offset ?? question.offset,
            'This room needs one supported question and answer route.',
            'Use one question handler in the examples/questions room.')
        }
        matches = local.matchQuestion(question,plan.catalog,source)
        direct.requireJournal(reopening)
      }
      const progress = deliveryProgress(dir,!!members,plan.emitted)
      const opened = await open(plan.launch(connect,progress))
      const listener = await open(delivery(dir, progress))
      // The job owns its local instances. Don't silently take a replacement
      // with an empty log for a source with no outstanding deliveries.
      const actual = {local:children.any ? membership(opened.hosts,members?.local)
        : [...opened.hosts].map(([alias,host]) => [alias,host.notebook]),listener:listener.notebook}
      if (members && JSON.stringify(members) !== JSON.stringify(actual)) {
        throw Error('Missing history: restore the original job instances and listener before reopening.')
      }
      await progress.check(opened.hosts)
      if (!members && reopening) store(definition,{file,caller,members:actual})
      const waiting = questions(plan,opened,progress,direct,matches)
      const exposed = waiting ? {...opened.public,questions:waiting} : opened.public
      const dispatch = dispatcher(plan,opened,alias => books.get(choices.get(alias))?.client(),{
        progress, ask:waiting?.ask,
        async publish(name, data, id) {
          if (fromChild) return // Public history reads the child's committed stream directly.
          await listener.receive(id,data)
          reports.push(data)
        },
      })
      const [start] = read(caller,'script').nodes
      const forward = plan.emitted ? {name:plan.emitted.event.name,log:progress.stream(start.alias.text,listener.notebook)} : plan.forward && {
        name:plan.forward.event, log:opened.hosts.get(plan.forward.binding).log,
      }
      return {alias:start.alias.text, public:exposed, questions:waiting, forward, choices, ended:progress.ended,
        watches:watches.map(({alias}) => opened.hosts.get(alias)), dispatch, members:actual}
    }
    function register(running) {
      if (running.public) callable.set(running.alias,running.public)
      job = running
    }
    if (existsSync(definition)) {
      register(yield* Effect.promise(() => launch(load(definition),true)))
      // A waiting call with no receipt is still unconfirmed. Keep the room
      // available for direct commands but don't let a new scan overtake it.
      yield* Effect.promise(() => job.dispatch().catch(cause => {
        if (!(cause instanceof PendingDelivery)) throw cause
        console.error(`${cause.message}. Delivery is still pending.`)
      }))
      if (job.questions) yield* Effect.promise(job.questions.list)
    }

    async function start(text,node) {
      if (job) return error('This room already has a running script. Use a fresh room for another start.')
      if (mounts.has(node.alias?.text)) return error(`@${node.alias.text} is already in use`,node.alias.range.start)
      const spec = {file:{path, text:readFileSync(path,'utf8')}, caller:text}
      // Don't publish a route or retain an open writer if saving the job fails.
      const attempt = await run(Scope.fork(scope,'sequential'))
      const startInScope = effect => Effect.runPromise(effect.pipe(Effect.provideService(Scope.Scope,attempt)))
      try {
        const running = await launch(spec,false,startInScope)
        store(definition,{...spec,members:running.members})
        register(running)
      } catch (cause) {
        await run(Scope.close(attempt,Exit.die(cause)))
        if (cause instanceof InvalidBinding) return error(cause.message,cause.offset)
        const report = cause.diagnostic?.fields
        if (report?.location) return error(`${formatLocation(report.location)}: ${report.message} ${report.hint ?? ''}`.trim())
        throw cause
      }
      return {kind:'started',alias:node.alias.text,book:[...job.choices.values()][0]}
    }

    async function scan(path) {
      if (!job) return error('Start the script before simulating a scan.')
      if (!job.watches.length) return error('This script has no Watch to scan.')
      await job.dispatch()
      if (job.ended?.()) return error(`This script ended with #${job.ended()}.`)
      const change = randomUUID()
      reports.length = 0
      for (const watch of job.watches) {
        if (job.ended?.()) break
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

    return async (request, afterReply) => {
      if (request?.op === 'questions') return job?.questions?.list() ?? []
      if (request?.op === 'answers') return direct.check(request.all === true)
      if (request?.op === 'scan' && typeof request.path === 'string') return scan(request.path)
      if (!['line','history','reply'].includes(request?.op) || typeof request.text !== 'string' || /[\r\n]/.test(request.text)) return error('Expected one line')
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
      let question
      if (request.op === 'reply') {
        if (node._tag !== 'input') return error('Reply with an operation call.')
        question = (await job?.questions?.list())?.find(q => q.id === request.id)
        if (!question) return error('That question is not open. Use /questions to see what is waiting.')
      }
      if (node._tag === 'output') return output(node)
      if (node._tag === 'eventReference') return error(`To read earlier events, use ./fabsh --history DIR '${text.trim()}'.`)
      if (node._tag === 'start') return start(text,node)
      if (node._tag === 'input') {
        const result = await direct.submit(node,question)
        if (node.actor.text === job?.alias && result.kind !== 'error') {
          if (afterReply) afterReply(job.dispatch)
          else await job.dispatch()
        } else if (result.kind !== 'error') await shared.catchUp()
        return result
      }
      return error('Expected a script start, operation, output read or event connection.')
    }
  })
}
