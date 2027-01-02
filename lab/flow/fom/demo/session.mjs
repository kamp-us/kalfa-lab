import { Effect } from 'effect'
import { readScript } from '../script.ts'
import { scriptStart, link } from '../engine.ts'
import { supplied } from './room.mjs'

export function prepare(file, name, caller, declarations, script = readScript(file)) {
  const invocation = scriptStart(caller, name, script.requirements, supplied)
  const {choices} = invocation
  const external = Object.fromEntries(Array.from(choices, ([key, target]) => [key,supplied[target]]))
  const plan = link(script, declarations, external, invocation)
  const streams = [...plan.definitions.map(d => d.when[0]), plan.forward?.binding]
  for (const alias of streams) {
    if (choices.has(alias)) throw Error(`No event stream on supplied @${alias}`)
  }
  return {choices, plan}
}

export class PendingDelivery extends Error {}

// A wait applies to one child or one event stream, not the whole room.
// Re-collect newly committed events without retrying blocked work in this
// pass. Still report the wait before accepting another external scan.
export function deliveryPass() {
  const waiting = new Map()
  return {
    async visit(key, work, child) {
      if (waiting.has(key)) return
      try { await work() }
      catch (cause) {
        if (!(cause instanceof PendingDelivery)) throw cause
        waiting.set(key,child ? new PendingDelivery(`@${child}: ${cause.message}`) : cause)
      }
    },
    finish() {
      if (waiting.size === 1) throw waiting.values().next().value
      if (waiting.size) throw new PendingDelivery([...waiting.values()].map(e => e.message).join('; '))
    },
  }
}

// A committed event can trigger another call. What goes outside the script
// is independent of what its internal listeners hear.
export function dispatcher(plan, {hosts, handle}, client, {progress, publish, ask}) {
  if (plan.questions?.length && !ask) throw Error('This script needs a room that can answer questions.')
  const io = {
    ...progress, mapped() {}, report:message => console.error(message),
    readOutput: (alias, key) => Effect.runPromise((client(alias) ?? hosts.get(alias)).outputs[key]),
  }
  return async function dispatch(sample) {
    const pass = deliveryPass()
    const queue = [], queued = new Set()
    function enqueue(event) {
      if (queued.has(event.id) || progress.load(JSON.stringify(['delivered',event.id]))) return
      queue.push(event)
      queued.add(event.id)
    }
    async function collect() {
      for (const [alias,host] of hosts) {
        if (host.dispatch) await pass.visit(host,() => host.dispatch(),alias)
        const {events} = await Effect.runPromise(host.log)
        for (const event of events) enqueue(event)
      }
    }
    if (sample) enqueue(sample)
    else await collect() // Reopening a job must not require another file change.
    for (const event of queue) {
      const key = JSON.stringify(['delivered',event.id])
      if (progress.load(key)) continue
      if (queued.size > 100) throw Error('Stopped at 100 events. Check for a feedback loop.')
      const [binding, name] = event.source
      await pass.visit(JSON.stringify(event.source), async () => {
        if (plan.forward?.binding === binding && plan.forward.event === name) await publish(name, event.data, event.id)
        ask?.(event)
        if (await handle(event, io) !== 'done') throw new PendingDelivery(`Unfinished event @${binding}#${name}`)
        progress.save(key, true)
      })
      await collect()
    }
    pass.finish()
  }
}
