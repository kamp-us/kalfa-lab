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

// A committed event can trigger another call. What goes outside the script
// is independent of what its internal listeners hear.
export function dispatcher(plan, {hosts, handle}, client, {progress, publish, ask}) {
  if (plan.questions?.length && !ask) throw Error('This script needs a room that can answer questions.')
  const io = {
    ...progress, mapped() {},
    readOutput: (alias, key) => Effect.runPromise((client(alias) ?? hosts.get(alias)).outputs[key]),
  }
  return async function dispatch(sample) {
    const queue = [], queued = new Set()
    function enqueue(event) {
      if (queued.has(event.id) || progress.load(JSON.stringify(['delivered',event.id]))) return
      queue.push(event)
      queued.add(event.id)
    }
    async function collect() {
      for (const host of hosts.values()) {
        await host.dispatch?.()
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
      if (plan.forward?.binding === binding && plan.forward.event === name) await publish(name, event.data, event.id)
      ask?.(event)
      if (await handle(event, io) !== 'done') throw new PendingDelivery(`Unfinished event @${binding}#${name}`)
      progress.save(key, true)
      await collect()
    }
  }
}
