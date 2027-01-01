// Test-only preload, following ci/recovery/observe.mjs. Observe the selected
// Program client: a second send might return a saved answer without executing.
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { Effect, Result } from 'effect'

const [, , directory, mode, , phase] = process.argv
const launch = process.env.REPAIR_LAUNCH_TRACE
const dir = launch ?? directory
const path = join(dir, 'frames.ndjson')
export const frame = existsSync(path)
  ? JSON.parse(readFileSync(path, 'utf8').trimEnd().split('\n').at(-1))
  : {outer: [], inner: [], executed: [], answers: [], verified: [], flags: []}
export function boundary() {
  appendFileSync(path, JSON.stringify(frame) + '\n')
}

// The launcher does not run the test driver. Snapshot its actual native calls
// so a fallback to @repair cannot impersonate the child’s @tool.
if (launch) process.on('exit', boundary)

// Let the driver submit the next event only when the previous native call
// has returned. Neither answer is released to the script, even as 'unknown'.
let ready
export async function hold(submit) {
  const saved = Promise.withResolvers()
  ready = saved.resolve
  await Promise.race([saved.promise, submit().then(() => {
    throw Error('Handler returned before its native answer was held')
  })])
  ready = undefined
}

const adapter = new URL('../../host.ts', import.meta.url).href
registerHooks({ load(url, context, next) {
  const result = next(url, context)
  if (url !== adapter) return result
  const source = String(result.source)
  const target = 'bind(notebook, program, host)'
  assert.equal(source.split(target).length, 2)
  return {...result, source: source.replace(target,
    'bind(notebook, program, globalThis.observeRepair(program.name, alias, notebook, host))')}
} })

globalThis.observeRepair = (name, alias, notebook, host) => {
  if (name !== 'Repair') return host
  function wrap(api, method, id) {
    return {...api, operations: {...api.operations, propose: input => Effect.gen(function* () {
      const attempts = mode === 'native' ? frame.outer : frame.inner
      attempts.push({method, id, notebook, alias, input: structuredClone(input)})
      const call = api.operations.propose(input)
      if (phase !== 'cut') return yield* call
      const answer = yield* Effect.result(call)
      if (Result.isFailure(answer)) assert.equal(answer.failure._tag, 'NeedsDecision')
      ready()
      return yield* Effect.never
    })}}
  }
  return {
    client: id => wrap(host.client(id), 'send', id),
    recover(pending) {
      assert.equal(pending.notebook, notebook)
      return wrap(host.recover(pending), 'lookup', pending.id)
    },
  }
}
