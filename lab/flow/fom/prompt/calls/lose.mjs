// Reuse the Save test's packed-host hook and one-shot journal fault, not
// its Save-specific observer (which also reads the caller's submissions).
import '../answers/observe.mjs'
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Effect, Result } from 'effect'
import { NotActive } from '../../../../../examples/notes/whole/Notes.ts'

globalThis.observeNotes = (dir, {name:actor, notebook}, host) => {
  function wrap(method, request, api) {
    return {...api, operations:Object.fromEntries(Object.entries(api.operations).map(([operation, invoke]) =>
      [operation, input => Effect.gen(function* () {
        const call = {method, actor, notebook, operation, request, input}
        appendFileSync(join(dir,'calls.log'), JSON.stringify(call)+'\n')
        if (operation !== 'archive') return yield* invoke(input)
        const result = yield* Effect.result(invoke(input))
        if (Result.isFailure(result)) {
          if (result.failure._tag === 'NotActive') assert.ok(result.failure instanceof NotActive)
          return yield* Effect.fail(result.failure)
        }
        const hold = join(dir,'hold')
        if (method === 'send' && existsSync(hold)) {
          writeFileSync(join(dir,'committed'),request)
          yield* Effect.promise(async () => {
            while (existsSync(hold)) await delay(10)
          })
        }
        return result.success
      })]))}
  }
  return {client:id => wrap('send',id,host.client(id)),
    recover:pending => wrap('lookup',pending.id,host.recover(pending))}
}
