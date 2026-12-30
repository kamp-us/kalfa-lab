import assert from 'node:assert/strict'
import test from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import { inspect } from './study.ts'

const review = { role: 'changes', operation: 'watch_reviews' }
const push = { role: 'changes', operation: 'watch_pushes' }
const log = { role: 'history', operation: 'record' }
const both = [review.operation, push.operation]
const room = new Map([
  ['local_listener', { offers: both }],
  ['recorder', { offers: [log.operation] }],
  ['watch', { needs: [review] }],
  ['audit', { needs: [review, push, log] }],
  ['watch_request', `from . use watch
args --request
watch --request $request as w`],
  ['report', `from . use watch_request, audit
args --request
watch_request --request $request as nested
audit --request $request as extra`],
])
const example = `from . use local_listener, watch_request
local_listener as sandbox
watch_request --request 41 with { changes: @sandbox } as trial
watch_request --request 42 as normal`

function refuse(action, ...details) {
  assert.throws(action, error => error instanceof Error && error.constructor === Error &&
    details.every(text => error.message.includes(text)), `Expected Error including ${details.join(', ')}`)
}

function compile(source, entries = room) {
  let plan
  assert.doesNotThrow(() => { plan = inspect(source, entries) })
  return plan
}

function observe(offers) {
  const events = []
  const listener = (kind, name) => call => events.push([kind, name, call])
  const project = new Map(Object.entries(offers).map(([role, operations]) =>
    [role, { offers: operations, receive: listener('project', role) }]))
  const host = {
    start: path => events.push(['start', path]),
    open(alias) {
      events.push(['open', alias])
      return listener('local', alias)
    },
    send: (provider, call) => events.push(['send', provider, call]),
  }
  return { project, host, events }
}

function sameBag(actual, expected) {
  const remaining = [...actual]
  for (const item of expected) {
    const index = remaining.findIndex(value => isDeepStrictEqual(value, item))
    assert.notEqual(index, -1, `Missing ${JSON.stringify(item)} in ${JSON.stringify(actual)}`)
    remaining.splice(index, 1)
  }
  assert.deepEqual(remaining, [])
}

function check(plan, offers, locals, starts, routes) {
  const { project, host, events } = observe(offers)
  const expected = locals.map(alias => ['open', alias])
  for (const name of [...locals, ...starts]) expected.push(['start', name.split('.')])
  const uses = []
  for (const [name, request, provider, need] of routes) {
    const path = name.split('.')
    uses.push({ ...need, path, provider })
    const call = { ...need, path, request }
    expected.push(['send', provider, call], provider === null
      ? ['project', need.role, call] : ['local', provider, call])
  }
  sameBag(plan.uses, uses)
  assert.doesNotThrow(() => plan.run(project, host))
  sameBag(events, expected)
}

function blocked(plan, offers, need, path) {
  const { project, host, events } = observe(offers)
  refuse(() => plan.run(project, host), need.role, need.operation, path)
  assert.deepEqual(events, [])
}

test('two calls inherit independently; repeat with fresh receivers before and after a refusal', () => {
  const plan = compile(example)
  const success = () => check(plan, { changes: both }, ['sandbox'], ['trial', 'trial.w', 'normal', 'normal.w'], [
    ['trial.w', 41, 'sandbox', review], ['normal.w', 42, null, review],
  ])
  success()
  success()
  blocked(plan, {}, review, 'normal > w')
  success()
  blocked(plan, { changes: [push.operation] }, review, 'normal > w')
  success()
})

test('change one recipient, then one request; a same-name listener never captures the project call', () => {
  for (const [target, number] of [['second', 9], ['changes', 9], ['changes', 10], ['second', 10]]) {
    const plan = compile(`from . use local_listener, watch, watch_request
local_listener as changes
local_listener as second
watch --request 9 as free
watch_request --request ${number} with { changes: @${target} } as chosen
watch_request --request 9 with { changes: @changes } as fixed`)
    check(plan, { changes: both }, ['changes', 'second'], ['free', 'chosen', 'chosen.w', 'fixed', 'fixed.w'], [
      ['free', 9, null, review], ['chosen.w', number, target, review], ['fixed.w', 9, 'changes', review],
    ])
    blocked(plan, {}, review, 'free')
  }
})

const report = `from . use report, local_listener, recorder
local_listener as sandbox
recorder as ledger
report --request 73 with { changes: @sandbox, history: @ledger } as trial`
const reportStarts = ['trial', 'trial.nested', 'trial.nested.w', 'trial.extra']
const inherited = [
  ['trial.nested.w', 73, 'sandbox', review],
  ['trial.extra', 73, 'sandbox', review], ['trial.extra', 73, 'sandbox', push],
]

test('binding reaches every operation in a fan-out, but leaves other roles alone', () => {
  const all = compile(report)
  const partial = compile(report.replace(', history: @ledger', ''))
  for (const plan of [all, partial, all]) {
    const bound = plan === all
    check(plan, bound ? {} : { history: [log.operation] }, ['sandbox', 'ledger'], reportStarts,
      [...inherited, ['trial.extra', 73, bound ? 'ledger' : null, log]])
  }
  blocked(partial, { history: both }, log, 'trial > extra')
})

test('same paths with different declarations: unsupported local or late project operation prevents all work', () => {
  const local = offers => new Map(room).set('local_listener', { offers })
  refuse(() => inspect(example, local([push.operation])), 'sandbox', review.role, review.operation, 'trial > w')
  refuse(() => inspect(report, local([review.operation])), 'sandbox', push.role, push.operation, 'trial > extra')
  const plan = compile(report.replace('changes: @sandbox, ', ''))
  blocked(plan, { changes: [review.operation] }, push, 'trial > extra')
  check(plan, { changes: both }, ['sandbox', 'ledger'], reportStarts, [
    ...inherited.map(([path, request, , need]) => [path, request, null, need]),
    ['trial.extra', 73, 'ledger', log],
  ])
  blocked(plan, { changes: [review.operation] }, push, 'trial > extra')
})

test('direct native needs, project roles and local aliases are not object properties', () => {
  const need = { role: 'constructor', operation: 'deliver' }
  const other = { role: 'toString', operation: 'deliver' }
  const entries = new Map([['constructor', { offers: ['deliver'] }], ['reader', { needs: [need, other] }]])
  const plan = compile(`from . use constructor, reader
constructor as __proto__
reader --request 9007199254740991 with { constructor: @__proto__ } as selected
reader --request 1 as plain`, entries)
  check(plan, { constructor: ['deliver'], toString: ['deliver'] }, ['__proto__'], ['selected', 'plain'], [
    ['selected', Number.MAX_SAFE_INTEGER, '__proto__', need], ['selected', Number.MAX_SAFE_INTEGER, null, other],
    ['plain', 1, null, need], ['plain', 1, null, other],
  ])
  blocked(plan, { toString: ['deliver'] }, need, 'plain')
})

test('a binding must uniquely select an earlier listener and a role used by that call', () => {
  for (const source of [
    example.replace('@sandbox', '@missing'),
    example.replace('local_listener as sandbox\n', '') + '\nlocal_listener as sandbox',
    example.replace('@sandbox', '@sandbox, changes: @sandbox'),
    example.replace('changes:', 'history:'),
    example.replace('local_listener as sandbox', 'watch_request --request 5 as sandbox'),
    example.replace('as normal', 'as trial'),
    example.replace('as sandbox', 'with { changes: @sandbox } as sandbox'),
  ]) refuse(() => inspect(source, room))
})

test('only forwarding wrappers, no cycles, extra declarations, listeners or bindings', () => {
  const wrapper = room.get('watch_request')
  for (const source of [
    wrapper.replaceAll('watch', 'report'),
    wrapper.replace('$request', '41'),
    wrapper.replace('$request', '$other'),
    wrapper.replace('args --request\n', ''),
    wrapper.replace('as w', 'with { changes: @sandbox } as w'),
    wrapper + '\nfrom . use local_listener\nlocal_listener as x',
    wrapper + '\nargs --request',
    wrapper + '\nuse @changes',
  ]) refuse(() => inspect(example, new Map(room).set('watch_request', source)))
})

test('reject malformed or unsupported roots rather than running the remaining valid lines', () => {
  for (const source of [
    ...['0', '01', '9007199254740992', '"41"', '41 --request 42'].map(arg => example.replace('41', arg)),
    example + '\nwatch_request --request',
    example.replace(' as trial', ''),
    example.replace(', watch_request', ''),
    example + '\nfrom . use watch_request',
    example + '\nfrom . use missing',
  ]) refuse(() => inspect(source, room))
})
