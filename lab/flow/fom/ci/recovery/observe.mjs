// Test-only preload. Observe the Program client actually used, not fabsh's request.
import assert from 'node:assert/strict'
import { subscribe } from 'node:diagnostics_channel'
import { appendFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { Effect } from 'effect'

const [, , dir, phase] = process.argv
function record(kind, data) {
  appendFileSync(join(dir, 'witness.ndjson'), JSON.stringify({ kind, data }) + '\n')
}

subscribe('child_process', ({ process: child }) => {
  child.once('spawn', () => {
    if (child.spawnfile !== process.execPath || !child.spawnargs.includes('--test')) return
    record('start', child.pid)
    child.once('exit', code => record('exit', code))
  })
})

const adapter = new URL('../../../host.ts', import.meta.url).href
registerHooks({ load(url, context, next) {
  const result = next(url, context)
  if (url !== adapter) return result
  const source = String(result.source)
  const target = 'bind(notebook, program, host)'
  assert.equal(source.split(target).length, 2)
  return { ...result, source: source.replace(target,
    'bind(notebook, program, globalThis.observeNative(program.name, notebook, host))') }
} })

globalThis.observeNative = (name, notebook, host) => {
  if (name !== 'Git' && name !== 'Node') return host
  const operation = name === 'Git' ? 'checkout' : 'test'
  function wrap(api, method, id, pending) {
    return { ...api, operations: { ...api.operations, [operation]: input => Effect.gen(function* () {
      record('inner', { method, id, notebook, input, operation })
      if (method === 'lookup') assert.equal(pending.notebook, notebook)
      if (name === 'Node' && phase === 'before-send' && method === 'send') {
        process.kill(process.pid, 'SIGKILL')
      }
      const value = yield* api.operations[operation](input)
      // Both passing and failing test verdicts are successful Program answers.
      if (name === 'Node' && phase === `${method}-cut`) {
        record('cut', value)
        process.kill(process.pid, 'SIGKILL')
      }
      return value
    }) } }
  }
  return {
    client: id => wrap(host.client(id), 'send', id),
    recover: pending => wrap(host.recover(pending), 'lookup', pending.id, pending),
  }
}
