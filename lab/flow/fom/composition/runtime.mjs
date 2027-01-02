import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Exit, Scope } from 'effect'
import { open } from '@kalfa/program/lab'
import { Notes } from '../../../../examples/notes/whole/Notes.ts'
import { read, write, trace, records, journal, notebook, perform, edit, externalEdit,
  log, emissions, liveWatch, liveBrief, liveAudit, Listener, liveListener } from './programs.mjs'
import { Brief, Audit, Watch, plan } from './plan.mjs'
import { Native, connectNative } from '../../host.ts'
import { scan } from '../watch/scan.mjs'

const watcher = new Native(Watch, liveWatch)

// Observe recipient state without opening a host (in particular after exit).
function committedScans(rows) {
  const applied = new Set(rows.filter(r => r._tag === 'applied').map(r => r.sourceId))
  let scans = []
  for (const row of rows) {
    if (row.msg?._tag === 'step_ok' && applied.has(row.id)) scans = row.msg.value.writes['["scans"]'] ?? scans
  }
  return scans
}
export async function snapshot(dir, audit, exit = null) {
  const rows = records(dir)
  const all = kind => rows.filter(r => r.kind === kind).map(r => r.value)
  const calls = (operation, method) => all('invoked').filter(r => r.operation === operation && r.method === method).map(r => r.input)
  // Count the Notes client's successful output taps, even if a caller
  // were to read twice but use the second answer only.
  const reads = []
  let change
  for (const row of rows) {
    if (row.kind === 'reading') change = row.value
    if (row.kind === 'output') reads.push({book:row.value.name, change, notes:row.value.notes})
  }
  return {
    pending: read(dir, 'queue').map(row => row.data.change),
    auditSends: calls('record', 'client'), auditLookups: calls('record', 'recover'),
    audit: audit ? committedScans(await log(dir, 'audit', Audit)) : [], reads,
    saved: all('waiting').map(row => row.value.request).filter(req => req.target[1] === 'review').map(req => req.input),
    sends: all('send').filter(req => req.target[1] === 'review').map(req => req.input),
    lookups: all('lookup').filter(req => req.target[1] === 'review').map(req => req.input),
    reviewSends: calls('review', 'client'), inputs: all('input'), replies: all('reply'),
    reports: emissions(await log(dir, 'brief', Brief)).map(event => event.data),
    public: all('receive'), exit,
  }
}
export async function evidence(dir, audit) {
  return {trace:records(dir), checkpoints:read(dir, 'checkpoints'), mine:await log(dir, 'mine', Notes),
    can:await log(dir, 'can', Notes), audit:audit ? await log(dir, 'audit', Audit) : [],
    brief:await log(dir, 'brief', Brief), listener:await log(dir, 'listener', Listener)}
}

// Observe operations at the Program API, not the evaluator's send/lookup intent.
function receiver(dir, host, notebook) {
  const observe = (api, method, id) => ({ operations: Object.fromEntries(
    Object.entries(api.operations).map(([operation, invoke]) => [operation, input => Effect.gen(function* () {
      trace(dir, 'invoked', {notebook, method, id, operation, input})
      return yield* invoke(input)
    })])
  ) })
  const api = {notebook}
  for (const method of ['client', 'recover']) {
    api[method] = arg => observe(host[method](arg), method, method === 'client' ? arg : arg.id)
  }
  return api
}

export async function session(dir, source, start, steps) {
  const {files, report, audit, engine, book, selected, forward} = plan(source, start, {mine:true,can:true})
  const queue = read(dir, 'queue')
  const checkpoints = new Map(read(dir, 'checkpoints'))
  await perform(Effect.gen(function* () {
    const owner = yield* Effect.scope
    let connection
    const attach = Effect.gen(function* () {
      const handle = yield* Scope.fork(owner, 'sequential')
      const host = yield* notebook(dir, selected).pipe(Effect.provideService(Scope.Scope, handle))
      connection = {handle, client:host.client()}
      trace(dir, 'open', host.identity)
    })
    if (read(dir, 'online')) yield* attach
    let interruption
    const job = yield* engine.launch(({name,alias,program,args}) => Effect.gen(function* () {
      if (program === Watch) return yield* connectNative(dir, alias, watcher, args)
      const live = {brief:liveBrief, audit:liveAudit}[name]
      const host = yield* open(program, live(dir), journal(dir, name), args)
      const [birth] = yield* Effect.promise(() => log(dir, name, program))
      if (birth._tag !== 'birth') throw Error(`Missing ${name} identity`)
      const target = receiver(dir, host, birth.state.notebook)
      return {alias, notebook:target.notebook, invoke:(kind,request) => dispatch(target,kind,request,interruption)}
    }))
    const listener = (yield* open(Listener, liveListener(dir), journal(dir, 'listener'))).client()
    const identify = alias => job.hosts.get(alias).notebook
    trace(dir, 'attach', {pid:process.pid, selected, audit:audit && identify(audit), brief:identify(report)})

    async function dispatch(target, kind, request, cut) {
      const {target: [alias, operation], notebook, id, input} = request
      trace(dir, kind, request)
      const api = kind === 'send' ? target.client(id) : target.recover({_tag:'OutcomeUnknown', notebook, id})
      const value = await Effect.runPromise(api.operations[operation](input))
      if (alias === report && cut === 'answered') process.exit(72)
      if (alias === audit && cut === 'audit-answered') process.exit(74)
      trace(dir, alias === report ? 'reply' : 'receipt', value)
      return { kind:'success', value }
    }

    async function drain(cut) {
      const client = connection?.client
      interruption = cut
      const pending = []
      for (const occurrence of queue) {
        const result = await job.handle({...occurrence, id:occurrence.data.change}, {
          // Reuse the storage keys in existing Remind recordings.
          key: (event, definition) => JSON.stringify([event.id,definition.chain.steps.at(-1).operation.binding]),
          load: key => structuredClone(checkpoints.get(key)),
          save(key, value) {
            checkpoints.set(key, structuredClone(value))
            write(dir, 'checkpoints', [...checkpoints])
            trace(dir, value.kind, {key, value:new Map(read(dir, 'checkpoints')).get(key)})
            if (cut === 'audit-done' && value.kind === 'done' && JSON.parse(key)[1] === audit) process.exit(73)
          },
          mapped(value) {
            trace(dir, 'mapped', value)
            if (cut === 'mapped') process.exit(71)
          },
          async readOutput(binding, name) {
            if (binding !== book) throw Error('Unexpected binding')
            if (!client) return undefined
            trace(dir, 'reading', occurrence.data.change)
            return Effect.runPromise(client.outputs[name])
          },
        })
        if (result === 'pending') pending.push(occurrence)
      }
      queue.splice(0,queue.length,...pending)
      write(dir, 'queue', queue)
      const events = emissions(await log(dir, 'brief', Brief))
      for (const event of events.slice(read(dir, 'published'))) {
        if (forward?.binding === report && event.name === forward.event) {
          await Effect.runPromise(listener.operations.receive(event.data))
        }
      }
      write(dir, 'published', events.length)
    }
    for (const step of steps) {
      switch (step.op) {
        case 'offline':
          if (!connection) break
          yield* Scope.close(connection.handle, Exit.succeed(undefined))
          connection = undefined
          write(dir, 'online', false)
          break
        case 'online':
          if (connection) break
          yield* attach
          write(dir, 'online', true)
          yield* Effect.promise(() => drain())
          break
        case 'archive': case 'add':
          if (connection && step.book === selected) yield* edit(connection.client, step)
          else yield* Effect.promise(() => externalEdit(dir, step))
          break
        case 'scan': {
          const {path, change} = step
          const event = yield* Effect.promise(() => scan(job.hosts.get(files), {path,change}))
          if (!event) break
          queue.push({source:event.source, data:event.data})
          write(dir, 'queue', queue)
          yield* Effect.promise(() => drain(step.cut))
          break
        }
        case 'restart': yield* Effect.promise(() => drain()); break
        case 'inspect': break
        default: throw Error('Unexpected step')
      }
      const state = yield* Effect.promise(() => snapshot(dir, audit))
      appendFileSync(join(dir, 'observations'), JSON.stringify(state) + '\n')
    }
  }))
}
