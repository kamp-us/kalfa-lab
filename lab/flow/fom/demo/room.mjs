// Fixtures for the sample room. Never apply a real patch or watch the user's files.
import { Effect } from 'effect'
import { Native, connectNative, nativeCaller } from '../../host.ts'
import { programs, NeedsDecision } from '../overnight.ts'
import { Watch, Brief, Audit } from '../composition/plan.mjs'
import { liveWatch, liveBrief, liveAudit, prepare, notebook } from '../composition/programs.mjs'
import { scan } from '../watch/scan.mjs'
import { Reviewer, liveReviewer, matchesReview } from '../questions/programs.mjs'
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

export function questionsRoom(dir) {
  const local = nativeRoom(dir, {
    watch: new Native(Watch, liveWatch),
    reviewer: new Native(Reviewer, liveReviewer),
  })
  return {...local, matchQuestion:matchesReview}
}

export function room(dir) {
  return nativeRoom(dir, {
    ...programs(services),
    watch: new Native(Watch, liveWatch),
    brief: new Native(Brief, liveBrief(dir)), audit: new Native(Audit, liveAudit(dir)),
  })
}

function nativeRoom(dir, catalog) {
  const entries = new Map(Object.entries(catalog))
  const declarations = Object.fromEntries(Array.from(entries, ([name, entry]) => [name, entry.program]))
  const connect = ({name, alias, args}) => Effect.gen(function* () {
    const host = yield* connectNative(dir, alias, entries.get(name), args)
    return {...host, invoke:nativeCaller(host, services)}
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
export async function* samples({name}, host, exposed) {
  if (name === 'watch') {
    for (const change of ['A','B']) {
      for (const path of ['./exports/mix.wav','./renders/mix.wav']) {
        const event = await scan(host, {path, change})
        if (event) yield event
      }
    }
  }
  if (name === 'feedback') {
    if (exposed && (exposed.notebook !== host.notebook || exposed.operation !== 'receive')) return
    for (const id of ['41','42']) {
      const comment = {id, revision:`rev-${id}`, body:'Check this edit', url:`local/${id}`}
      if (exposed) {
        const reply = await exposed.invoke('send',{
          id, notebook:exposed.notebook, target:[exposed.alias,exposed.name], input:comment,
        })
        if (reply.kind !== 'success' || reply.value !== true) throw Error('Comment not accepted')
      } else await Effect.runPromise(host.call('send',id,'receive',comment))
      const {events} = await Effect.runPromise(host.log)
      yield events.findLast(event => event.source[1] === 'commented')
    }
  }
}
