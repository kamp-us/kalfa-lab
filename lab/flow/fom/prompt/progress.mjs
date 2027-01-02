import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'

export function store(path, value) {
  writeFileSync(path+'.next',JSON.stringify(value),{mode:0o600})
  renameSync(path+'.next',path)
}
export const load = path => JSON.parse(readFileSync(path,'utf8'))

// Each script tracks only its own event streams. Its parent doesn't have
// to receive those events to let the child resume unfinished work.
export function deliveryProgress(dir, reopening) {
  const history = join(dir,'progress.json')
  if (reopening && !existsSync(history)) throw Error('Missing delivery progress for this job.')
  const states = new Map(existsSync(history) ? load(history) : [])
  return {
    load:key => structuredClone(states.get(key)),
    save(key,state) {
      const next = new Map(states).set(key,structuredClone(state))
      store(history,[...next])
      states.set(key,next.get(key))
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
