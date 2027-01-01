import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Exit, Scope } from 'effect'
import { open } from '@kalfa/program/lab'
import { Notes } from '../../../../examples/notes/whole/Notes.ts'
import { run as evaluate } from '../fom.ts'
import { read, write, trace, records, journal, notebook, perform, edit, externalEdit,
  log, emissions, liveBrief, liveAudit, Listener, liveListener } from './programs.mjs'
import { Brief, Audit, plan } from './plan.mjs'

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
  const {directory, files, report, audit, definitions, book, selected, forward} = plan(source, start, {mine:true,can:true})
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
    const targets = new Map()
    for (const [alias, key, program, live] of [[audit,'audit',Audit,liveAudit], [report,'brief',Brief,liveBrief]]) {
      if (!alias) continue
      const host = yield* open(program, live(dir), journal(dir, key))
      const [birth] = yield* Effect.promise(() => log(dir, key, program))
      if (birth._tag !== 'birth') throw Error(`Missing ${key} identity`)
      targets.set(alias, receiver(dir, host, birth.state.notebook))
    }
    const listener = (yield* open(Listener, liveListener(dir), journal(dir, 'listener'))).client()
    const identify = alias => targets.get(alias).notebook
    trace(dir, 'attach', {pid:process.pid, selected, audit:audit && identify(audit), brief:identify(report)})

    async function dispatch(kind, request, cut) {
      const {target: [alias, operation], notebook, id, input} = request
      if (identify(alias) !== notebook) throw Error('Wrong receiver')
      const target = targets.get(alias)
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
      for (const occurrence of queue) {
        for (const definition of definitions) {
          // One handler per destination here. FOM keys both checkpoints and
          // requests by occurrence ID; scope that ID, never the event data.
          const alias = definition.chain.steps.at(-1).operation.binding
          const id = JSON.stringify([occurrence.data.change, alias])
          await evaluate(definition, {...occurrence, id}, {
            identify, load: key => structuredClone(checkpoints.get(key)),
            save(key, value) {
              checkpoints.set(key, structuredClone(value))
              write(dir, 'checkpoints', [...checkpoints])
              trace(dir, value.kind, {key, value:new Map(read(dir, 'checkpoints')).get(key)})
              if (alias === audit && value.kind === 'done' && cut === 'audit-done') process.exit(73)
            },
            mapped(value) {
              trace(dir, 'mapped', value)
              if (alias === report && cut === 'mapped') process.exit(71)
            },
            async readOutput(binding, name) {
              if (binding !== book) throw Error('Unexpected binding')
              if (!client) return undefined
              trace(dir, 'reading', occurrence.data.change)
              return Effect.runPromise(client.outputs[name])
            },
            send: req => dispatch('send', req, cut), lookup: req => dispatch('lookup', req, cut),
          })
        }
      }
      while (queue.length && [...targets.keys()].every(alias =>
        checkpoints.get(JSON.stringify([queue[0].data.change, alias]))?.kind === 'done')) queue.shift()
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
          const name = path.slice(directory.length + 1)
          if (!path.startsWith(directory + '/') || !name || name.includes('/') || name === '.' || name === '..') break
          queue.push({source:[files,'scanned'], data:{path,change}})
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
