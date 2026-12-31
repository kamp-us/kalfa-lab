import test from 'node:test'
import assert from 'node:assert/strict'
import {atRecipients} from './Save.laws.ts'
import {Flow, FlowLive} from './Flow.ts'
import {Effect, Schema} from 'effect'
import {open} from '@kalfa/program/lab'
import {memoryJournal} from '@kampus/tea/mem'

const flows = {main: 'f', side: 'g', idle: 'h'}, books = {left: 'x', right: 'y', spare: 'z'}
const check = atRecipients(flows, books)
const a = {id: 'a', actor: 'ada', name: 'notes', text: 'same', notebook: 'x'}
const b = {...a, id: 'b', actor: 'scout'}, c = {...a, id: 'c', notebook: 'y'}
const miss = {...a, id: 'miss', notebook: null}, held = {...c, id: 'held'}
const prepared = [a, c, b, miss, held].map(p => ({...p, flow: p === c || p === held ? 'g' : 'f'}))
const plan = {prepared, sent: ['c', 'b', 'a']}
const call = ({id, text}) => ({id, text})
const snapshot = {flows, books, result: null, prepared: {main: [a, b, miss], side: [c, held], idle: []},
  received: {left: [call(b), call(a)], right: [call(c)], spare: []}}
const copy = v => JSON.parse(JSON.stringify(v))

test('complete ordered evidence survives independent serialization', () => {
  assert.equal(check(plan, snapshot), 'pass')
  assert.equal(check(copy(plan), copy(snapshot)), 'pass')
  assert.equal(check({...plan, sent: ['a', 'b', 'c']}, snapshot), 'fail')
})
test('missing, malformed or impossible evidence cannot support a verdict', () => {
  for (const field of ['flows', 'books', 'prepared', 'received']) {
    for (const key of Object.keys(snapshot[field])) {
      const s = copy(snapshot)
      delete s[field][key]
      assert.equal(check(plan, s), 'inconclusive', `${field}.${key}`)
    }
  }
  for (const breakShape of [s => s.received.spare = null, s => delete s.prepared.main[0].actor,
    s => s.received.left[0].text = 42, s => s.books.spare = 1]) {
    const s = copy(snapshot); breakShape(s); assert.equal(check(plan, s), 'inconclusive')
  }
  for (const sent of [['absent'], ['miss'], ['a', 'a']]) assert.equal(check({prepared, sent}, snapshot), 'inconclusive')
  for (const patch of [{notebook: 'outside'}, {flow: 'outside'}, {id: 'a'}]) {
    assert.equal(check({...plan, prepared: [...prepared, {...prepared[4], id: 'extra', ...patch}]}, snapshot), 'inconclusive')
  }
})
test('changed addresses or traffic fail even with identical texts and idle slots', () => {
  for (const change of [s => s.flows.idle = 'new', s => s.books.left = 'new',
    s => s.prepared.main.reverse(), s => s.prepared.idle.push({...a, id: 'extra'}),
    s => s.prepared.side.pop(), s => s.prepared.main[0].name = 'other', s => s.prepared.main[1].actor = 'ada',
    s => s.prepared.side[0].text = 'wrong', s => s.prepared.main[0].id = 'unexpected',
    s => s.prepared.main[2].notebook = 'x', s => s.received.left.reverse(), s => s.received.left.pop(),
    s => s.received.spare.push(call(miss)), s => s.received.right.push(call(held)),
    s => s.received.left[0].text = 'wrong', s => s.received.left.push(s.received.right.pop())]) {
    const s = copy(snapshot); change(s); assert.equal(check(plan, s), 'fail', String(change))
  }
})
const input = {id: 'opaque / 0', actor: 'ada', name: 'notes', text: ''}
test('both preparation schemas preserve opaque ids and empty text, never empty ids', () => {
  const {input: request, success} = Flow.operations.prepare
  assert.equal(Schema.is(success)({...input, notebook: ''}), false)
  for (const [schema, value] of [[request, input], [success, {...input, notebook: null}], [success, {...input, notebook: 'x'}]]) {
    assert.equal(Schema.is(schema)(value), true)
    assert.equal(Schema.is(schema)({...value, id: ''}), false)
  }
})
test('validation precedes reservation and conflict checks without replacing a binding', () =>
  Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const h = yield* open(Flow, FlowLive, memoryJournal({fenced: true}))
    const ops = id => h.client(id).operations
    const outcome = effect => Effect.match(effect, {onFailure: ({_tag, id}) => ({_tag, id}), onSuccess: v => v === true})
    const bind = (id, notebook) => outcome(ops(id).bind({name: 'notes', notebook}))
    const rejected = id => ({_tag: 'NotAccepted', id})
    assert.equal(yield* bind('old', 'x'), true)
    assert.deepEqual(yield* bind('old', ''), rejected('old'))
    assert.deepEqual(yield* bind('old', 'y'), {_tag: 'RequestConflict', id: 'old'})
    assert.deepEqual(yield* bind('fresh', ''), rejected('fresh'))
    assert.deepEqual(yield* outcome(ops('invalid').prepare({...input, id: ''})), rejected('invalid'))
    assert.deepEqual(yield* ops('probe').prepare(input), {...input, notebook: 'x'})
    assert.equal(yield* bind('fresh', 'y'), true)
    const corrected = {...input, id: 'second'}
    assert.deepEqual(yield* ops('after').prepare(corrected), {...corrected, notebook: 'y'})
  }))))
