import assert from 'node:assert/strict'
import { appendFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { resolve } from 'node:path'
import { Effect } from 'effect'
import { open as realOpen } from '@kalfa/program/lab'
export * from '@kalfa/program/lab'

// Preload only in serve.mjs. Keep the witness outside the room across restarts.
const witness = resolve(process.argv[2], '..', 'sends')
registerHooks({resolve(specifier, context, next) {
  return specifier === '@kalfa/program/lab'
    ? {url:import.meta.url, shortCircuit:true}
    : next(specifier, context)
}})

export function open(program, setup, journal, ...args) {
  const real = realOpen(program, setup, journal, ...args)
  if (program.name !== 'Inbox') return real
  return Effect.gen(function* () {
    const host = yield* real
    const page = yield* Effect.promise(() => journal.read(JSON.stringify([program.name, 'log']), 0))
    assert.equal(page._tag, 'read')
    const birth = JSON.parse(page.entries[0].record).record
    assert.equal(birth._tag, 'birth')
    const {notebook} = birth.state
    // Don't wrap recover. Count executions, including duplicate requests that
    // return a cached answer without entering the handler a second time.
    return {...host, client(request) {
      const client = host.client(request)
      return {...client, operations:{...client.operations, notify(input) {
        return Effect.gen(function* () {
          appendFileSync(witness, JSON.stringify({notebook, request, input}) + '\n')
          return yield* client.operations.notify(input)
        })
      }}}
    }}
  })
}
