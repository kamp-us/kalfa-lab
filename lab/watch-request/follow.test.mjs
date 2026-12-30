import assert from 'node:assert/strict'
import test from 'node:test'
import { inspect } from './study.ts'

// Keep the same listener, number and inner alias. Change only what the sibling asks for.
const operations = ['watch_reviews', 'watch_pushes', 'watch_checks']
const room = new Map()
for (const [i, operation] of operations.entries()) {
  room.set(`leaf_${i}`, { needs: [{ role: 'changes', operation }] })
  room.set(`wrap_${i}`, `from . use leaf_${i}\nargs --request\nleaf_${i} --request $request as w`)
}

function run(plan, offers, missing) {
  const started = [], sent = [], received = []
  const project = new Map([['changes', { offers, receive: call => received.push(call) }]])
  const host = {
    start: path => started.push(path), open: () => assert.fail('no local listener'),
    send: (provider, call) => sent.push({ provider, call }),
  }
  if (missing !== undefined) {
    assert.throws(() => plan.run(project, host), error => {
      assert.equal(Object.getPrototypeOf(error), Error.prototype)
      assert.ok(error.message.includes(`call_${missing} > w`), error.message)
      assert.ok(error.message.includes(operations[missing]), error.message)
      return true
    })
    assert.deepEqual({ started, sent, received }, { started: [], sent: [], received: [] })
    return
  }
  assert.doesNotThrow(() => plan.run(project, host))
  const expected = operations.map((operation, i) => ({
    path: [`call_${i}`, 'w'], request: 41, role: 'changes', operation,
  }))
  const byPath = (a, b) => a.path[0].localeCompare(b.path[0])
  assert.deepEqual(received.toSorted(byPath), expected)
  assert.deepEqual(sent.toSorted((a, b) => byPath(a.call, b.call)), expected.map(call => ({ provider: null, call })))
}

test('approving one sibling never approves a different operation on the same listener', () => {
  for (const order of [[0, 1, 2], [2, 1, 0]]) {
    const lines = order.map(i => `wrap_${i} --request 41 as call_${i}`)
    const plan = inspect(['from . use wrap_0, wrap_1, wrap_2', ...lines].join('\n'), room)
    run(plan, operations)
    for (const missing of order) run(plan, operations.filter((_, i) => i !== missing), missing)
    run(plan, operations)
  }
})
