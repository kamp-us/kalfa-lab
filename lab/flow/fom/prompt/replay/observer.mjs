import assert from 'node:assert/strict'
import { appendFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { Effect } from 'effect'
import { open as realOpen } from '@kalfa/program/lab'
export * from '@kalfa/program/lab'

// Import the real entry before installing the worker-only redirect. Nothing
// about the dispatcher's checkpoints, progress format or lookup order is used.
let directory, cut
export function observe(dir, interruption) {
  directory = dir
  cut = interruption
  registerHooks({resolve(specifier, context, next) {
    return specifier === '@kalfa/program/lab'
      ? {url:import.meta.url, shortCircuit:true}
      : next(specifier, context)
  }})
}

export function applied(rows) {
  const ids = new Set(rows.filter(row => row._tag === 'applied').map(row => row.sourceId))
  return rows.filter(row => row._tag === 'message' && row.msg._tag === 'step_ok' && ids.has(row.id))
    .map(row => row.msg)
}

function record(entry) {
  appendFileSync(join(directory, 'witness'), JSON.stringify(entry) + '\n')
}

export function open(program, setup, journal, ...args) {
  const real = realOpen(program, setup, journal, ...args)
  const operation = {Watch:'scan', Brief:'review', Listener:'receive'}[program.name]
  if (!operation) return real
  const rows = Effect.promise(async () => {
    const page = await journal.read(JSON.stringify([program.name, 'log']), 0)
    assert.equal(page._tag, 'read')
    return page.entries.map(entry => JSON.parse(entry.record).record)
  })
  return Effect.gen(function* () {
    const host = yield* real
    const [birth] = yield* rows
    assert.equal(birth._tag, 'birth')
    const {notebook} = birth.state
    // Only client is a send. In particular, leave recover(...).operations
    // completely untouched, and count every execution even on a cache hit.
    return {...host, client(request) {
      const client = host.client(request)
      function send(input) {
        return Effect.gen(function* () {
          const interrupt = cut === program.name.toLowerCase()
          const number = interrupt || request == null ? applied(yield* rows).length : undefined
          if (operation !== 'scan') record({operation, request, notebook, input})
          const reply = yield* client.operations[operation](input)
          if (number !== undefined) {
            // An unkeyed client generates its own id inside the effect. Read
            // that actual id back; never supply or replace one in the test.
            const steps = applied(yield* rows)
            assert.equal(steps.length, number + 1)
            const {cmd, value} = steps[number]
            assert.equal(cmd.operation, operation)
            assert.deepEqual(cmd.input, input)
            if (request != null) assert.equal(cmd.id, request)
            else if (operation !== 'scan') record({generated:cmd.id})
            if (interrupt) {
              if (operation === 'scan') assert.deepEqual(value.events, [{_tag:'event', name:'scanned', data:cmd.input}])
              if (operation === 'review') assert.equal(value.events[0]?.name, 'reported')
              record({cut, request:cmd.id})
              process.kill(process.pid, 'SIGKILL')
              return yield* Effect.never
            }
          }
          return reply
        })
      }
      return {...client, operations:{...client.operations, [operation]:send}}
    }}
  })
}
