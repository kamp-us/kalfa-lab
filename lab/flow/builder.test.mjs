import assert from 'node:assert/strict'
import test from 'node:test'
import { Program } from '@kalfa/program'
import { Schema } from 'effect'
import { compile } from './compile.ts'
import { run } from './flow.ts'
import { catalog, NeedsDecision } from './overnight.ts'

const overnight = `on @pr#commented (
  -> @repair:propose
  -> @checks:verify

  on NeedsDecision -> @pr:flag
)`
const source = 'on @2-feed#new_item ( -> @build-x:plan-2 -> @audit:9run on user-choice -> @_desk:review )'
const input = Schema.Struct({ question: Schema.String })
const output = Schema.Struct({ answer: Schema.Number })
class Refusal extends Schema.TaggedError()('user-choice', { reason: Schema.String }) {}
class Twin extends Schema.TaggedError()('user-choice', { reason: Schema.String }) {}

function programs({ event = input, next = output, error = Refusal, caught = error,
  thenError = Schema.Never, handlerError = Schema.Never } = {}) {
  const plan = { input, success: output, error }
  const verify = { input: next, success: Schema.Boolean, error: thenError }
  const review = { input: caught, success: Schema.Boolean, error: handlerError }
  const make = (name, operations, events = {}) => Program.make(name, { args: {}, outputs: {}, events, operations })
  return {
    '2-feed': make('Feed', {}, { other: event, new_item: event }),
    'build-x': make('Builder', { other: plan, 'plan-2': plan }),
    audit: make('Auditor', { other: verify, '9run': verify }),
    _desk: make('Inbox', { other: review, review }),
  }
}

const expected = {
  when: ['2-feed', 'new_item'], call: ['build-x', 'plan-2'], then: ['audit', '9run'],
  onError: [Refusal, '_desk', 'review'],
}

function accepted(text, declarations, route) {
  let actual
  assert.doesNotThrow(() => { actual = compile(text, declarations) }, text)
  assert.deepEqual(actual, route)
  return actual
}

function rejected(text, declarations) {
  assert.throws(() => compile(text, declarations), Error, text)
}

test('the submitted Overnight route binds the real declared class', () => {
  accepted(overnight, catalog, {
    when: ['pr', 'commented'], call: ['repair', 'propose'], then: ['checks', 'verify'],
    onError: [NeedsDecision, 'pr', 'flag'],
  })
})

test('layout, comments and either nested form preserve all endpoint names', () => {
  const declarations = programs()
  for (const text of [source, source.replace('-> @_desk:review', '( -> @_desk:review )'),
    ['\t// on @pr#commented (', '', 'on\t@2-feed#new_item (', '->@build-x:plan-2',
      '  // -> @audit:other', '\t->@audit:9run', 'on\tuser-choice (', '', '->@_desk:review))', '// end', ''].join('\r\n'),
    source.replaceAll(' -> ', '->'),
  ]) accepted(text, declarations, expected)
})

test('reject the entire draft, including unsupported prefixes, suffixes, tokens and bodies', () => {
  const declarations = programs()
  for (const text of ['', '// nothing', `ps\n${source}`, `# room\n${source}`, `${source}\nps`,
    `${source}\n${source}`, `${source} // not a full line`, `${source}\n"`, `${source})`,
    source.slice(0, -1), source.replace('(', ''), source.replace('(', '').slice(0, -1),
    source.replace('on @', 'on@'), source.replace('on user', 'onuser'), source.replace('on user', 'on\nuser'),
    source.replace('on @', 'on\n@'), source.replace('@2-feed', '2-feed'), source.replace('#', ':'),
    source.replace('#', ' #'), source.replace('#', '# '), source.replace(':', ' :'), source.replace(':', ': '),
    source.replace(':', '.'), source.replace('@audit', 'audit'), source.replace('->', '=>'),
    source.replace('on ', '"on" '), source.replace('user-choice', '"user-choice"'),
    source.replace('review', '"review"'), source.replace('-> @build-x:plan-2', ''),
    source.replace('-> @audit:9run', ''), source.replace('on user-choice -> @_desk:review', ''),
    source.replace('on user', '-> @audit:9run on user'), source.replace('on user', 'on user-choice -> @_desk:review on user'),
    source.replace('on user', '\n# room\non user'), source.replace('on user', '// text\non user'),
    source.replace('choice ->', 'choice\n->'), source.replace('-> @_desk', '->\n@_desk'),
    source.replace('-> @_desk:review', '( -> @_desk:review -> @_desk:review )'),
    source.replace('-> @_desk:review', '( )'), source.replace('-> @_desk:review', '( -> @_desk:review'),
  ]) rejected(text, declarations)
})

test('resolve every alias and member exactly, never via a prototype or a class name', () => {
  const declarations = programs()
  for (const alias of Object.keys(declarations)) {
    const inherited = Object.assign(Object.create(declarations), declarations)
    delete inherited[alias]
    rejected(source, inherited)
    rejected(source.replace(`@${alias}`, '@absent'), declarations)
  }
  for (const name of ['new_item', 'plan-2', '9run', 'review', 'user-choice']) {
    rejected(source.replace(name, 'missing'), declarations)
  }
  rejected(source.replace('user-choice', 'Refusal'), declarations)
  const alternatives = Object.assign(Object.create(null), declarations, {
    constructor: declarations['2-feed'], make: declarations['build-x'],
    check: declarations.audit, report: declarations._desk,
  })
  accepted('on @constructor#other (->@make:other ->@check:other on user-choice ->@report:other)', alternatives, {
    when: ['constructor', 'other'], call: ['make', 'other'], then: ['check', 'other'],
    onError: [Refusal, 'report', 'other'],
  })
})

test('rebind identical text to the current declarations, including replacement in place', () => {
  const declarations = programs()
  const first = accepted(source, declarations, expected)
  const replacement = programs({ error: Twin })
  declarations['build-x'] = replacement['build-x']
  rejected(source, declarations)
  declarations._desk = replacement._desk
  accepted(source, declarations, { ...expected, onError: [Twin, '_desk', 'review'] })
  assert.equal(first.onError[0], Refusal)
})

test('schema identity, declared tagged error and both non-failing terminal operations are required', () => {
  for (const change of [
    { event: Schema.Struct({ question: Schema.String }) }, { next: Schema.Struct({ answer: Schema.Number }) },
    { caught: Twin }, { error: Schema.Never }, { error: Schema.String },
    { error: Schema.Struct({ _tag: Schema.Literal('user-choice'), reason: Schema.String }) },
    { thenError: Refusal }, { handlerError: Refusal },
  ]) rejected(source, programs(change))
})

for (const refused of [false, true]) {
  test(`compiled ${refused ? 'refusal' : 'success'} resumes both unknown sends and completes once`, async () => {
    const declarations = programs()
    const route = accepted(source, declarations, expected)
    const occurrence = { id: 'one', source: expected.when, data: { question: 'why?' } }
    const value = refused ? new Refusal({ reason: 'unclear' }) : { answer: 42 }
    const terminal = refused ? expected.onError.slice(1) : expected.then
    const sent = [], looked = []
    const saved = new Map()
    const io = {
      identify: alias => `book:${alias}`,
      load: id => structuredClone(saved.get(id)),
      save: (id, checkpoint) => saved.set(id, structuredClone(checkpoint)),
      async send(request) {
        sent.push({ ...request })
        return { kind: 'unknown' }
      },
      async lookup(request) {
        looked.push(request)
        const original = sent.find(s => s.notebook === request.notebook && s.id === request.id)
        assert.ok(original, 'lookup must refer to a prior send')
        assert.deepEqual(request, original)
        if (original === sent[0]) return refused ? { kind: 'failure', error: value } : { kind: 'success', value }
        return { kind: 'success', value: true }
      },
    }
    const play = (event = occurrence) => run(route, declarations, event, io)
    for (const source of [['elsewhere', 'new_item'], ['2-feed', 'other']]) {
      assert.equal(await play({ ...occurrence, source }), 'done')
    }
    assert.deepEqual(sent, [])
    assert.equal(await play(), 'pending')
    assert.deepEqual(sent.map(s => s.target), [expected.call])
    assert.deepEqual(sent[0].input, occurrence.data)
    assert.equal(looked.length, 0)
    assert.equal(await play(), 'pending')
    assert.deepEqual(looked, [sent[0]])
    assert.deepEqual(sent.map(s => s.target), [expected.call, terminal])
    assert.deepEqual(sent[1].input, value)
    for (const request of sent) {
      assert.equal(typeof request.id, 'string')
      assert.equal(request.notebook, io.identify(request.target[0]))
    }
    assert.equal(await play(), 'done')
    assert.deepEqual(looked.at(-1), sent[1])
    const lookups = looked.length
    assert.equal(await play(), 'done')
    assert.equal(looked.length, lookups)
    assert.equal(sent.length, 2)
  })
}
