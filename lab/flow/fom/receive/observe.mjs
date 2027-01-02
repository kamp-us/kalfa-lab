// Loaded only in the room process (--import). Keep the real client and
// operation bodies: observe execution, not construction of an Effect.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

const host = new URL('../../host.ts', import.meta.url).href
const programs = new URL('../startup/programs.mjs', import.meta.url).href
const patches = new Map([
  [host, [['return client.operations[name]!(input)', `return Effect.suspend(() => {
      if (program.name === 'Feedback' && name === 'receive')
        process.send({type:'attempt', method:kind, notebook, request:id, input})
      return client.operations[name]!(input)
    })`]]],
  [programs, [
    ['verify: Effect.fn(function* (proposal) {', '$&\n          yield* Effect.promise(() => globalThis.holdVerify(proposal))'],
    ['return finding\n', "process.send({type:'completed'})\n          return finding\n"],
  ]],
])
registerHooks({load(url, context, next) {
  const result = next(url, context)
  if (!patches.has(url)) return result
  let source = String(result.source)
  for (const [before, after] of patches.get(url)) {
    assert.equal(source.split(before).length, 2, before)
    source = source.replace(before, after)
  }
  return {...result, source}
}})

let release
globalThis.holdVerify = proposal => new Promise(resolve => {
  assert.equal(release, undefined)
  release = resolve
  process.send({type:'entered', proposal})
})
process.on('message', command => {
  if (command === 'flush') return process.send({type:'flushed'})
  assert.equal(command, 'release')
  release()
  release = undefined
})
process.channel.unref() // don't prevent graceful room shutdown
