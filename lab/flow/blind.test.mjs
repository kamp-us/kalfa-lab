import test from 'node:test'
import assert from 'node:assert/strict'
import { Schema as S } from 'effect'
import { Program } from '@kalfa/program'
import { compile } from './compile.ts'
import { run } from './flow.ts'
import { catalog, NeedsDecision } from './overnight.ts'

const sample = `on @pr#commented (
  -> @repair:propose
  -> @checks:verify

  on NeedsDecision -> @pr:flag
)`
const expected = {
  when: ['pr', 'commented'], call: ['repair', 'propose'], then: ['checks', 'verify'],
  onError: [NeedsDecision, 'pr', 'flag']
}

function bind(text, declarations, wanted) {
  let route
  assert.doesNotThrow(() => { route = compile(text, declarations) }, text)
  assert.deepEqual(route, wanted, text)
  assert.equal(route.onError[0], wanted.onError[0])
  return route
}
function reject(text, declarations = catalog, label = text) {
  assert.throws(() => compile(text, declarations), Error, label)
}

test('public route: formatting does not change bindings', () => {
  for (const text of [
    sample,
    `\n// draft\n${sample}\n\n`,
    sample.replace('NeedsDecision -> @pr:flag', 'NeedsDecision ( -> @pr:flag )'),
    sample.replace('-> @pr:flag', '(\n  // escalate\n\n-> @pr:flag\n)')
      .replaceAll(' ', '\t').replaceAll('\n', '\r\n') + '\r\n',
    sample.replaceAll('  ', '').replaceAll('-> ', '->')
  ]) bind(text, catalog, expected)
})

const Ticket = S.Struct({ number: S.Number, note: S.String })
const Patch = S.Struct({ diff: S.String })
const fields = { reason: S.String }
class Halt extends S.TaggedError()('4-Review_', fields) {}
class Other extends S.TaggedError()('4-Review_', fields) {}
class Plain extends S.TaggedClass()('4-Review_', fields) {}
const program = (name, events, operations) => Program.make(name, { args: {}, outputs: {}, events, operations })
const terminal = (input, error = S.Never) => ({ input, success: S.String, error })
function host({ event = Ticket, input = Ticket, output = Patch, next = Patch,
  error = Halt, handler = error, secondError, handlerError } = {}) {
  return {
    constructor: program('Mailbox', { '9-ready': event }, {}),
    '_forge': program('Builder', {}, { 'try-it': { input, success: output, error } }),
    '2-audit': program('Inspector', {}, { audit_2: terminal(next, secondError) }),
    desk_: program('Human', {}, { '3-fix': terminal(handler, handlerError) })
  }
}
const draft = `on @constructor#9-ready (
  -> @_forge:try-it
  -> @2-audit:audit_2
  on 4-Review_ (
    -> @desk_:3-fix
  )
)`
const target = {
  when: ['constructor', '9-ready'], call: ['_forge', 'try-it'], then: ['2-audit', 'audit_2'],
  onError: [Halt, 'desk_', '3-fix']
}

test('bind current declarations, not the public example, class name, or a previous same-tag class', () => {
  bind(draft, host(), target)
  bind(draft, host({ error: Other }), { ...target, onError: [Other, 'desk_', '3-fix'] })
  const choices = host()
  choices.toString = choices._forge
  choices.desk_ = program('Human', {}, { '3-fix': terminal(Halt), extra: terminal(Halt) })
  bind(draft.replace('_forge', 'toString'), choices, { ...target, call: ['toString', 'try-it'] })
  bind(draft.replace('3-fix', 'extra'), choices, { ...target, onError: [Halt, 'desk_', 'extra'] })
  const same = `on @x#same (
    -> @y:same
    -> @z:same
    on 4-Review_ -> @w:same
  )`
  const declarations = Object.assign(Object.create(null), {
    w: program('Last', {}, { same: terminal(Other) }),
    z: program('Next', {}, { same: terminal(Patch) }),
    y: program('First', {}, { same: { input: Ticket, success: Patch, error: Other } }),
    x: program('Source', { same: Ticket }, {})
  })
  bind(same, declarations, {
    when: ['x', 'same'], call: ['y', 'same'], then: ['z', 'same'], onError: [Other, 'w', 'same']
  })
})

test('structural omissions, extra steps, and malformed tokens fail closed', () => {
  for (const [from, to] of [
    ['on @', 'on@'], ['on Needs', 'onNeeds'], ['on @', 'when @'],
    ['@pr#', 'pr#'], ['@pr#', '@pr #'], ['#commented', '# commented'],
    ['@pr#', '@pr:'], ['@repair:', '@repair#'], ['@repair:', '@ repair:'],
    ['repair:', 'repair :'], [':verify', ': verify'], [':flag', ': flag'],
    ['-> @repair', '@repair'], ['-> @checks', '=> @checks'], ['-> @pr', '@pr'],
    ['  -> @repair:propose', ''], ['  -> @checks:verify', ''],
    ['  on NeedsDecision -> @pr:flag', ''], ['on NeedsDecision', 'on'],
    ['on NeedsDecision', 'NeedsDecision'], ['NeedsDecision ->', 'NeedsDecision\n ->'],
    ['NeedsDecision -> @pr:flag', 'NeedsDecision ( )'],
    ['-> @pr:flag', '( -> @pr:flag\n -> @pr:flag )'],
    ['-> @pr:flag', '( -> @pr:flag'], [' (', ''], [')', ''],
    ['on NeedsDecision', '-> @checks:verify\n  on NeedsDecision'],
    [')', '  -> @checks:verify\n)'], [')', '  on NeedsDecision -> @pr:flag\n)'],
    ['-> @checks:verify\n\n  on NeedsDecision -> @pr:flag', 'on NeedsDecision -> @pr:flag\n  -> @checks:verify']
  ]) reject(sample.replace(from, to))
  reject('')
  reject('// nothing here\n')
  reject(sample.replace(' (', '').replace(')', ''))
})

test('consume the entire submission, not a matching substring or the first handler', () => {
  for (const text of [
    `junk\n${sample}`, `${sample}\nstop`, `${sample})`, `${sample}\n${sample}`,
    `${sample} // trailing`, sample.replace(':verify', ':verify // trailing'),
    sample.replace(':flag', ':flag extra'), sample.replace('-> @checks', '-> #room\n  -> @checks'),
    sample.replace('@pr#commented', '"@pr#commented"'), sample.replace('@pr:flag', "'@pr:flag'"),
    sample.replace('-> @repair', '// -> @repair'), sample.replace('on Needs', 'on "NeedsDecision"\n  on Needs')
  ]) reject(text)
})

test('resolve every reference on its specified own alias, in the right namespace', () => {
  const declarations = host()
  // An illegal spelling must fail even if it would resolve in this host.
  for (const alias of ['-forge', 'forge.io', 'forgé', 'x/y', '']) {
    reject(draft.replace('_forge', alias), { ...declarations, [alias]: declarations._forge })
  }
  for (const alias of Object.keys(declarations)) {
    const inherited = Object.assign(Object.create({ [alias]: declarations[alias] }), declarations)
    delete inherited[alias]
    reject(draft, inherited, `inherited ${alias}`)
    reject(draft.replace(`@${alias}`, '@absent'), declarations)
  }
  for (const [from, to] of [
    ['9-ready', '9-Ready'], ['try-it', 'try-it2'], ['audit_2', 'audit'], ['3-fix', 'fix'],
    ['4-Review_', 'Halt'], ['4-Review_', '4-review_'], ['_forge', 'Builder'],
    ['@constructor#9-ready', '@_forge#try-it'], ['@desk_:3-fix', '@constructor:9-ready'],
    ['@2-audit:audit_2', '@desk_:audit_2'], ['@_forge:try-it', '@2-audit:try-it']
  ]) reject(draft.replace(from, to), declarations)
})

test('each schema edge is identity-sensitive; tagged data is not necessarily a declared error', () => {
  for (const [label, change] of Object.entries({
    event: { event: S.Struct({ number: S.Number, note: S.String }) },
    success: { next: S.Struct({ diff: S.String }) },
    handler: { handler: Other },
    never: { error: S.Never },
    untagged: { error: S.String },
    taggedRecord: { error: S.TaggedStruct('4-Review_', fields) },
    taggedClass: { error: Plain },
    fallibleSecond: { secondError: Halt },
    fallibleHandler: { handlerError: Halt }
  })) reject(draft, host(change), label)
})

// Capture values at the IO boundary. Each run gets a fresh IO object and a
// newly compiled route; only the saved checkpoint carries progress forward.
async function replay(refusal) {
  const declarations = host()
  const data = { number: 31, note: 'please check' }
  const patch = { diff: 'one line' }
  const error = new Halt({ reason: 'ambiguous' })
  const occurrence = { id: refusal ? 'refusal' : 'success', source: ['constructor', '9-ready'], data }
  const saved = new Map()
  const calls = []
  const moved = new Set()
  const unknown = { kind: 'unknown' }
  const first = refusal ? { kind: 'failure', error } : { kind: 'success', value: patch }
  const last = { kind: 'success', value: 'finished' }
  const endpoint = refusal ? ['desk_', '3-fix'] : target.then
  function record(method, request) {
    const { target: to, notebook, id, input } = request
    calls.push({ method, target: [...to], notebook, id, input: { ...input } })
    if (to[0] === target.call[0]) {
      assert.deepEqual(to, target.call)
      return method === 'send' && !refusal ? unknown : first
    }
    assert.deepEqual(to, endpoint)
    return method === 'send' ? unknown : last
  }
  async function step(status) {
    const route = bind(draft, declarations, target)
    let result
    await assert.doesNotReject(async () => {
      result = await run(route, declarations, occurrence, {
        identify: alias => `${moved.has(alias) ? 'new' : 'original'}:${alias}`,
        load: id => saved.get(id), save: (id, value) => saved.set(id, value),
        send: async request => record('send', request), lookup: async request => record('lookup', request)
      })
    })
    assert.equal(result, status)
  }
  const seen = []
  function sent(endpoint, payload) {
    const id = calls[seen.length]?.id
    assert.equal(typeof id, 'string')
    const request = { method: 'send', target: endpoint, notebook: `original:${endpoint[0]}`, id, input: payload }
    seen.push(request)
    return { ...request, method: 'lookup' }
  }
  await step('pending')
  const primaryLookup = sent(target.call, { number: 31, note: 'please check' })
  if (!refusal) {
    assert.deepEqual(calls, seen)
    moved.add('_forge')
    await step('pending')
    assert.deepEqual(calls, seen)
    moved.delete('_forge')
    await step('pending')
    seen.push(primaryLookup)
  }
  const terminalLookup = sent(endpoint, refusal ? { _tag: '4-Review_', reason: 'ambiguous' } : { diff: 'one line' })
  assert.deepEqual(calls, seen)

  // Reconstruct the terminal input even when the terminal itself is unreachable.
  moved.add(endpoint[0])
  await step('pending')
  seen.push(primaryLookup)
  assert.deepEqual(calls, seen)
  moved.delete(endpoint[0])
  await step('done')
  seen.push(primaryLookup, terminalLookup)
  assert.deepEqual(calls, seen)
  await step('done')
  assert.deepEqual(calls, seen)
}

test('success resumes both unknowns at the original recipient, then stays done', () => replay(false))
test('refusal sends the declared error only to the handler and resumes its unknown', () => replay(true))
