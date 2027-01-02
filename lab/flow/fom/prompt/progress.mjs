import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect, Schema } from 'effect'

export function store(path, value) {
  writeFileSync(path+'.next',JSON.stringify(value),{mode:0o600})
  renameSync(path+'.next',path)
}
export const load = path => JSON.parse(readFileSync(path,'utf8'))

// Each script tracks only its own event streams. Its parent doesn't have
// to receive those events to let the child resume unfinished work.
export function deliveryProgress(dir, reopening, emitted) {
  const history = join(dir,'progress.json')
  if (reopening && !existsSync(history)) throw Error('Missing delivery progress for this job.')
  const states = new Map(existsSync(history) ? load(history) : [])
  // There is no second 'closed' flag to lose between the event write
  // and a crash. Rebuild the stream and admission check from the same rows.
  const events = []
  const decode = emitted && Schema.decodeUnknownSync(Schema.toCodecJson(emitted.schema),{onExcessProperty:'error'})
  function validate(key,state) {
    const {id,name,final,data} = state.emission
    const parts = JSON.parse(key)
    if (!emitted || name !== emitted.event.name || final !== emitted.event.final ||
        state.kind !== 'done' || !Array.isArray(parts) || parts.length !== 2 ||
        typeof parts[0] !== 'string' || !Number.isSafeInteger(parts[1]) || parts[1] < 0 ||
        typeof id !== 'string' || !id || events.some(e => e.id === id || e.final)) {
      throw Error('Invalid script event history')
    }
    decode(data)
  }
  for (const [key,state] of states) {
    if (!state.emission) continue
    validate(key,state)
    events.push(state.emission)
  }
  const ended = () => events.at(-1)?.final ? events.at(-1).name : undefined
  return {
    ended,
    stream(alias,notebook) {
      return Effect.sync(() => ({notebook,events:events.map(({id,name,data}) =>
        ({id,source:[alias,name],data:decode(structuredClone(data))}))}))
    },
    load:key => structuredClone(states.get(key)),
    save(key,state) {
      if (state.emission) validate(key,state)
      // A waiting call can finish after another handler. Persist completion
      // order rather than the position of its original waiting checkpoint.
      const next = new Map(states)
      next.delete(key)
      next.set(key,structuredClone(state))
      store(history,[...next])
      states.delete(key)
      states.set(key,next.get(key))
      if (state.emission) events.push(states.get(key).emission)
    },
    async check(hosts) {
      const recorded = new Set()
      for (const host of hosts.values()) {
        const {events} = await Effect.runPromise(host.log)
        for (const event of events) {
          recorded.add(event.id)
          if (!reopening && !states.has(JSON.stringify(['delivered',event.id]))) {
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
      if (!existsSync(history)) store(history,[])
    },
  }
}

export function membership(hosts, saved) {
  const local = [...hosts].map(([alias,host]) => host.members
    ? [alias,host.notebook,host.members] : [alias,host.notebook])
  if (saved && JSON.stringify(saved) !== JSON.stringify(local)) {
    throw Error('Missing history: restore the original job instances and listener before reopening.')
  }
  return local
}
