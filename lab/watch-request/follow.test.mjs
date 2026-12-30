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

test('approving one sibling never approves a different operation on the same project listener', () => {
  for (const order of [[0, 1, 2], [2, 1, 0]]) {
    const lines = order.map(i => `wrap_${i} --request 41 as call_${i}`)
    const plan = inspect(['from . use wrap_0, wrap_1, wrap_2', ...lines].join('\n'), room)
    run(plan, operations)
    for (const missing of order) run(plan, operations.filter((_, i) => i !== missing), missing)
    run(plan, operations)
  }
})

test('one local listener must serve all three siblings, in either order', () => {
  for (const order of [[0, 1, 2], [2, 1, 0]]) {
    const source = [
      'from . use listener, wrap_0, wrap_1, wrap_2', 'listener as sandbox',
      ...order.map(i => `wrap_${i} --request 41 with { changes: @sandbox } as call_${i}`),
    ].join('\n')
    const compile = offers => inspect(source, new Map(room).set('listener', { offers }))
    const success = () => {
      const received = []
      const plan = compile(operations)
      plan.run(new Map(), {
        start() {}, send() {},
        open(alias) {
          assert.equal(alias, 'sandbox')
          return call => received.push([call.path.join(' > '), call.operation])
        },
      })
      assert.deepEqual(received.sort(), operations.map((operation, i) => [`call_${i} > w`, operation]))
    }
    success()
    for (const missing of order) {
      assert.throws(() => compile(operations.filter((_, i) => i !== missing)), error => {
        assert.equal(Object.getPrototypeOf(error), Error.prototype)
        for (const detail of ['sandbox', operations[missing], `call_${missing} > w`])
          assert.ok(error.message.includes(detail), error.message)
        return true
      })
    }
    success()
  }
})

const declarations = new Map(room).set('listener', { offers: operations })
const local = 'listener as changes'
const selected = 'wrap_0 --request 41 with { changes: @changes } as trial'
const compile = (lines, entries = declarations) =>
  inspect(['from . use listener, wrap_0', ...lines].join('\n'), entries)

test('distinguish a missing name, a late listener and an earlier non-listener', () => {
  assert.throws(() => compile([selected]), /no local listener named @changes/i)
  assert.throws(() => compile([selected, local]), /start @changes before trial/i)
  assert.throws(() => compile(['wrap_0 --request 41 as changes', selected]), /@changes is not a listener/i)
})

test('identify which changes listener to fix even when both have the same name', () => {
  const pushes = { offers: ['watch_pushes'] }
  assert.throws(() => compile([local, selected], new Map(room).set('listener', pushes)),
    /local listener @changes cannot provide changes.watch_reviews at trial > w/i)
  const plan = compile([local, 'wrap_0 --request 41 as trial'])
  const none = () => assert.fail('the job must not start')
  const project = new Map([['changes', { ...pushes, receive: none }]])
  assert.throws(() => plan.run(project, { start: none, open: none, send: none }),
    /project listener @changes cannot provide changes.watch_reviews at trial > w/i)
})
