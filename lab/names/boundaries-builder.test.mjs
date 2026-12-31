import test from 'node:test'
import assert from 'node:assert/strict'
import { Effect, Schema } from 'effect'
import { open } from '@kalfa/program/lab'
import { memoryJournal } from '@kampus/tea/mem'
import { Flow, FlowLive } from './Flow.ts'
import { atRecipients } from './Save.laws.ts'

const flows = { live: 'f1', unused: 'f2' }, books = { dest: 'b1', idle: 'b2' }
const check = atRecipients(flows, books)
const first = { id: 'i', actor: 'ada', name: 'notes', text: '', notebook: 'b1' }
const second = { ...first, id: 'j' }, missing = { ...first, id: 'k', notebook: null }
const live = [first, second, missing], dest = [{ id: 'j', text: '' }, { id: 'i', text: '' }]
const plan = { prepared: live.map(row => ({ ...row, flow: 'f1' })), sent: ['j', 'i'] }
const snapshot = { flows, books, prepared: { live, unused: [] }, received: { dest, idle: [] } }

test('compare ordered recipient histories, including empty journals and independent send order', () => {
  assert.equal(check(plan, snapshot), 'pass')
  assert.equal(check(plan, JSON.parse(JSON.stringify(snapshot))), 'pass')
  assert.equal(check(plan, { ...snapshot, received: { dest: [...dest].reverse(), idle: [] } }), 'fail')
  assert.equal(check(plan, { ...snapshot, prepared: { live: [...live].reverse(), unused: [] } }), 'fail')
  assert.equal(check(plan, { ...snapshot, received: { dest, idle: [{ id: 'k', text: '' }] } }), 'fail')
  assert.equal(check(plan, { ...snapshot, flows: { ...flows, unused: 'new' } }), 'fail')
  assert.equal(check(plan, { ...snapshot, books: { ...books, idle: 'new' } }), 'fail')
})

test('missing addresses or journals, malformed evidence and invalid plans are inconclusive', () => {
  for (const section of Object.keys(snapshot)) {
    for (const slot of Object.keys(snapshot[section])) {
      const partial = structuredClone(snapshot)
      delete partial[section][slot]
      assert.equal(check(plan, partial), 'inconclusive', `${section}.${slot}`)
    }
  }
  assert.equal(check(plan, { ...snapshot, received: { dest, idle: [{}] } }), 'inconclusive')
  assert.equal(check(plan, { ...snapshot, books: { ...books, idle: '' } }), 'inconclusive')
  const outside = { ...plan.prepared[0], notebook: 'outside' }
  assert.equal(check({ prepared: [outside], sent: [] }, snapshot), 'inconclusive')
  assert.equal(check({ ...plan, sent: ['k'] }, snapshot), 'inconclusive')
})

const input = { actor: 'noor', name: 'other', text: '', id: 'opaque: /42' }
test('prepare schemas require a nonempty ID but not nonempty text', () => {
  const { input: request, success } = Flow.operations.prepare
  assert.ok(Schema.is(request)(input))
  assert.ok(!Schema.is(request)({ ...input, id: '' }))
  assert.ok(Schema.is(success)({ ...input, notebook: null }))
  assert.ok(!Schema.is(success)({ ...input, id: '', notebook: 'A' }))
  assert.ok(!Schema.is(success)({ ...input, notebook: '' }))
})

function rejected(operation, id, _tag = 'NotAccepted') {
  return Effect.match(operation, {
    onFailure: error => assert.deepEqual(error, { _tag, id }),
    onSuccess: () => assert.fail(`unexpected acceptance of ${id}`),
  })
}

test('validate before dispatch and deduplication; only accepted IDs stay reserved', () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const h = yield* open(Flow, FlowLive, memoryJournal({ fenced: true }))
    const ops = id => h.client(id).operations
    const bind = (id, notebook) => ops(id).bind({ name: input.name, notebook })
    const outcome = effect => Effect.match(effect, { onSuccess: v => v, onFailure: e => e })
    assert.equal(yield* outcome(bind('used', 'A')), true)
    yield* rejected(bind('used', ''), 'used')
    yield* rejected(bind('used', 'B'), 'used', 'RequestConflict')
    assert.deepEqual(yield* ops('read').prepare(input), { ...input, notebook: 'A' })
    yield* rejected(bind('new', ''), 'new')
    assert.deepEqual(yield* ops('verify').prepare(input), { ...input, notebook: 'A' })
    assert.equal(yield* outcome(bind('new', 'B')), true)
    yield* rejected(ops('call').prepare({ ...input, id: '' }), 'call')
    assert.deepEqual(yield* ops('call').prepare(input), { ...input, notebook: 'B' })
  }))))
