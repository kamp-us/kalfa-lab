import { Effect } from 'effect'
import { readScript } from '../script.ts'
import { bindings, link } from '../engine.ts'
import { supplied } from './room.mjs'

export function prepare(file, name, caller, declarations) {
  const script = readScript(file)
  const choices = bindings(caller, name, script.requirements, supplied)
  const external = Object.fromEntries(Array.from(choices, ([key, target]) => [key,supplied[target]]))
  const plan = link(script, declarations, external)
  const streams = [...plan.definitions.map(d => d.when[0]), plan.forward?.binding]
  for (const alias of streams) {
    if (choices.has(alias)) throw Error(`No event stream on supplied @${alias}`)
  }
  return {choices, plan}
}

// A committed event can trigger another call. What goes outside the script
// is independent of what its internal listeners hear.
export function dispatcher(plan, {hosts, handle}, client, {progress, publish}) {
  const io = {
    ...progress, mapped() {},
    readOutput: (alias, key) => Effect.runPromise((client(alias) ?? hosts.get(alias)).outputs[key]),
  }
  return async function dispatch(sample) {
    const queue = [sample]
    const queued = new Set([sample.id])
    for (const event of queue) {
      const key = JSON.stringify(['delivered',event.id])
      if (progress.load(key)) continue
      if (queued.size > 100) throw Error('Stopped at 100 events. Check for a feedback loop.')
      const [binding, name] = event.source
      if (plan.forward?.binding === binding && plan.forward.event === name) await publish(name, event.data)
      if (await handle(event, io) !== 'done') throw Error(`Unfinished event @${binding}#${name}`)
      progress.save(key, true)
      for (const host of hosts.values()) {
        const {events} = await Effect.runPromise(host.log)
        for (const row of events) {
          if (queued.has(row.id) || progress.load(JSON.stringify(['delivered',row.id]))) continue
          queue.push(row)
          queued.add(row.id)
        }
      }
    }
  }
}
