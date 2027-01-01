// Fixtures for the sample room. Never apply a real patch or watch the user's files.
import { Effect } from 'effect'
import { Native, connectNative, nativeCaller } from '../../host.ts'
import { programs, NeedsDecision } from '../overnight.ts'
import { Watch, Brief, Audit } from '../composition/plan.mjs'
import { liveBrief, liveAudit, prepare, notebook } from '../composition/programs.mjs'
import { Notes } from '../../../../examples/notes/whole/Notes.ts'

export const services = {
  prepare: comment => comment.id === '41' ? Effect.succeed('sample patch')
    : Effect.fail(new NeedsDecision({reason:'Missing context'})),
  inspect: () => Effect.succeed({verdict:'verified', evidence:'sample check'}),
  received() {}, observe() {},
}
const examples = {
  mine:['./exports/mix.wav: lower the kick', './exports/mix.wav: soften the snare'],
  can:['./exports/mix.wav: check the bass'],
}
export const supplied = Object.fromEntries(Object.keys(examples).map(name => [name, Notes]))

export function room(dir) {
  const entries = new Map(Object.entries({
    ...programs(services),
    watch: {program:Watch},
    brief: new Native(Brief, liveBrief(dir)), audit: new Native(Audit, liveAudit(dir)),
  }))
  const declarations = Object.fromEntries(Array.from(entries, ([name, entry]) => [name, entry.program]))
  const connect = ({name, alias}) => Effect.gen(function* () {
    // The packed host only opens argument-free Programs. The fixture, not
    // a native watcher, consumes Watch's checked path and supplies scans.
    if (name === 'watch') return {alias, notebook:alias, log:Effect.succeed({events:[]}),
      invoke() { throw Error('Watch has no operations') }}
    const host = yield* connectNative(dir, alias, entries.get(name))
    return {...host, invoke:nativeCaller(host, NeedsDecision, services)}
  })
  const attach = choices => Effect.gen(function* () {
    const clients = new Map()
    if (choices.size) yield* Effect.promise(() => prepare(dir, examples))
    for (const name of new Set(choices.values())) clients.set(name,(yield* notebook(dir,name)).client())
    return alias => clients.get(choices.get(alias))
  })
  return {declarations, connect, attach}
}

// Supply inputs at the Program boundary, independent of which handlers the file contains.
export async function* samples({name, alias, args}, host) {
  if (name === 'watch') {
    for (const change of ['A','B']) yield {
      id:JSON.stringify([alias, change]), source:[alias,'scanned'], data:{path:`${args.path}/mix.wav`,change},
    }
  }
  if (name === 'feedback') {
    for (const id of ['41','42']) {
      const comment = {id, revision:`rev-${id}`, body:'Check this edit', url:`local/${id}`}
      await Effect.runPromise(host.call('send',id,'receive',comment))
      const {events} = await Effect.runPromise(host.log)
      yield events.findLast(event => event.source[1] === 'commented')
    }
  }
}
