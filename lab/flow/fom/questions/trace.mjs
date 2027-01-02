import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { Effect } from 'effect'

// Observe the selected native client, not the caller's requested method.
// Resending to a deduplicating receiver could return the same old answer.
export function trace(record, committed = () => {}) {
  function wrap(client, method, notebook, request) {
    const answer = input => Effect.gen(function* () {
      record({method, notebook, request, input:structuredClone(input)})
      const reply = yield* client.operations.answer(input)
      if (method === 'send') committed(request,reply)
      return reply
    })
    return {...client, operations:{...client.operations,answer}}
  }
  globalThis.observeReviewer = (host, notebook) => ({
    ...host,
    client:id => wrap(host.client(id),'send',notebook,id),
    recover:pending => wrap(host.recover(pending),'lookup',notebook,pending.id),
  })
  const file = new URL('../../host.ts', import.meta.url).href
  registerHooks({load(url, context, next) {
    const result = next(url, context)
    if (url !== file) return result
    const source = String(result.source), site = 'bind(notebook, program, host)'
    assert.equal(source.split(site).length, 2, site)
    return {...result, source:source.replace(site, `bind(notebook, program, program.name === 'Reviewer'
      ? globalThis.observeReviewer(host,notebook) : host)`)}
  }})
}
