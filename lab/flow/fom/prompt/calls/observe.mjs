// Test-only preload: observe executed operations at the packed host boundary,
// before the room can translate a reply or report a different request.
import assert from 'node:assert/strict'
import { appendFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { Effect } from 'effect'

const programs = new URL('../../composition/programs.mjs', import.meta.url).href
registerHooks({load(url, context, next) {
  const result = next(url, context)
  if (url !== programs) return result
  const source = String(result.source)
  const start = 'const host = yield* open(Notes, NotesLive, store)'
  const target = 'return {identity, recover:host.recover, client(request) {'
  for (const part of [start, target]) assert.equal(source.split(part).length, 2)
  return {...result, source:source.replace(start, 'const raw = yield* open(Notes, NotesLive, store)')
    .replace(target, `const host = globalThis.observeCalls(dir,identity,raw)\n  ${target}`)}
}})

globalThis.observeCalls = (dir, {name:actor, notebook}, host) => {
  function wrap(method, request, api) {
    const operations = Object.fromEntries(Object.entries(api.operations).map(([operation, invoke]) =>
      [operation, input => Effect.suspend(() => {
        const call = {method, actor, notebook, operation, request, input}
        appendFileSync(join(dir, 'calls.log'), JSON.stringify(call) + '\n')
        return invoke(input)
      })]))
    return {...api, operations}
  }
  return {
    client:request => wrap('send', request, host.client(request)),
    recover:pending => wrap('lookup', pending.id, host.recover(pending)),
  }
}
