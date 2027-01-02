// Observe actual Feedback client effects in the private room, including
// lookups that leave no new journal entry. Do not gate verification.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

const host = new URL('../../host.ts', import.meta.url).href
registerHooks({load(url, context, next) {
  const result = next(url, context)
  if (url !== host) return result
  const source = String(result.source), call = 'return client.operations[name]!(input)'
  assert.equal(source.split(call).length, 2, call)
  return {...result, source:source.replace(call, `return Effect.suspend(() => {
      if (program.name === 'Feedback' && name === 'receive')
        process.send({type:'attempt', method:kind, notebook, request:id, input})
      ${call}
    })`)}
}})

process.on('message', command => {
  assert.equal(command, 'flush')
  process.send({type:'flushed'})
})
process.channel.unref()
