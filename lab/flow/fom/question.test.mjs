import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect, Schema as S } from 'effect'
import { memoryJournal } from '@kampus/tea/mem'
import { Native, nativeCaller } from '../host.ts'
import { Reviewer, liveReviewer, NotOutstanding } from './questions/programs.mjs'
import { Program } from '@kalfa/program'
import { read } from '@kalfa/fabsh'
import { handlers, parse } from './snippet.ts'
import { checkedScript, readScript } from './script.ts'

test('Reviewer refuses a new decision without a pending edit but preserves earlier replies',async () => {
  const ledger = memoryJournal({fenced:true})
  const entry = new Native(Reviewer,liveReviewer)
  for (const method of ['send','lookup']) {
    await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const host = yield* entry.connect('peer',ledger)
      const call = nativeCaller(host,{observe(){}})
      const request = (id,op,input) => Effect.promise(() => call(method,{
        id,notebook:host.notebook,target:['peer',op],input,
      }))
      const edit = {path:'./exports/mix.wav',change:'a'}
      const decision = {change:'a',decision:'keep'}
      assert.deepEqual(yield* request('first','review',edit),{kind:'success',value:true})
      assert.deepEqual(yield* request('choice','answer',decision),{kind:'success',value:decision})
      const extra = yield* request('extra','answer',decision)
      assert.equal(extra.kind,'failure')
      assert.ok(extra.error instanceof NotOutstanding)
      assert.equal(extra.error.change,'a')
    })))
  }
})

const scan = S.Struct({ path: S.String, change: S.String })
const answer = S.Struct({ change: S.String, decision: S.Literals(['keep', 'redo']) })
const action = input => ({ input, success: S.Boolean, error: S.Never })
const reviewer = Program.make('Reviewer', {
  args: {}, outputs: {}, events: { asks: scan },
  operations: { review: action(scan), answer: action(answer), other: action(answer), bare: action(S.String) },
})
const catalog = { left: reviewer, right: reviewer }
const header = `from . use reviewer
reviewer as left
reviewer as right
operations resolve @right:answer
`
const ordinary = 'on @left#asks -> @right:review'
const question = 'on @right#asks -> ? -> @right:answer'
const path = 'decision.fab'
const script = text => readScript({ path, text })
const check = text => checkedScript(script(text), catalog)

function rejected(text) {
  let hint
  assert.throws(() => check(text), error => {
    const { declared, fields } = error.diagnostic
    assert.equal(declared.code, 'fabsh/invalid-question')
    const lines = text.slice(0, text.lastIndexOf('?')).split('\n')
    assert.deepEqual(fields.location, { _tag: 'repo', path, line: lines.length, column: lines.at(-1).length + 1 })
    hint = fields.hint
    assert.ok(hint.trim())
    return true
  })
  return hint
}

test('mixed bodies point to the first incompatible statement in either order', () => {
  const operation = 'operations review ( -> @right:review )'
  for (const [text,line,column] of [
    [`${ordinary}\n${ordinary}\n${operation}`,3,1],
    [`${ordinary}\n${question}\n\n    ${operation}`,4,5],
    [`${operation}\n  ${ordinary}\n${question}`,2,3],
  ]) {
    assert.throws(() => script(text), error => {
      assert.equal(error.diagnostic.declared.code,'fabsh/invalid-script')
      assert.deepEqual(error.diagnostic.fields.location,{_tag:'repo',path,line,column})
      return true
    })
  }
})

test('a misplaced Program start belongs before public declarations as well as handlers', () => {
  const late = 'reviewer as right'
  const setup = header.replace(late + '\n','')
  for (const body of [setup, setup + 'events asks @left#asks\n', setup + ordinary + '\n']) {
    const text = `${body}${late}\n${question}`
    assert.throws(() => script(text), error => {
      const {declared,fields} = error.diagnostic
      assert.equal(declared.code,'fabsh/invalid-script')
      assert.deepEqual(fields.location,{_tag:'repo',path,line:body.split('\n').length,column:1})
      assert.match(fields.hint,/before operations, events and the first on handler/)
      return true
    })
    const repaired = text.replace(late + '\n','').replace('operations',late + '\noperations')
    assert.equal(check(repaired).definitions.length,body.includes(ordinary) ? 1 : 0)
  }
})

test('questions retain both token offsets and never become ordinary calls', () => {
  for (const body of [ordinary + '\n' + question, 'on @right#asks (\n  -> ?\n  -> @right:answer\n)\n' + ordinary]) {
    const text = header + body
    const parsed = script(text)
    const start = text.indexOf('on @right#asks')
    const end = text.indexOf('\n' + ordinary, start)
    assert.deepEqual(parsed.questions, [{ _tag: 'question',
      range: {start, end: end < 0 ? text.length : end, source: {path}},
      when: ['right', 'asks'], offset: text.indexOf('?'),
      call: { target: ['right', 'answer'], offset: text.lastIndexOf('@right:answer') } }])
    assert.equal(parsed.handlers.length, 1)
    assert.deepEqual(check(text).definitions.map(d => d.when), [['left', 'asks']])
  }
  assert.deepEqual(check(header + question).definitions, [])
  assert.deepEqual(script(header + ordinary).questions, [])
  assert.throws(() => parse(question))
  assert.throws(() => handlers(read(ordinary + '\n' + question, 'script')))
})

test('lookalike siblings and operations are not interchangeable; the suggested forwarding line repairs the mismatch', () => {
  for (const exposure of ['@left:answer', '@right:other']) {
    for (const body of [question, ordinary + '\r\n\r\non @right#asks (\r\n     -> ? -> @right:answer\r\n)']) {
      const bad = header.replace('@right:answer', exposure) + body
      const hint = rejected(bad)
      const repair = hint.match(/operations resolve @\w+:\w+/)[0]
      const fixed = bad.replace(/^operations .+$/m, repair)
      assert.deepEqual(script(fixed).exposure.call.target, ['right', 'answer'])
      check(fixed)
    }
  }
  const left = question.replace('@right:answer', '@left:answer')
  rejected(header + left)
  check(header.replace('@right:answer', '@left:answer') + left)
})

test('both endpoints must exist locally, the operation must have named input, and the source is exclusive', () => {
  rejected(header.replace(/operations .+\n/, '') + question)
  rejected(header + question.replace('#asks', '#missing'))
  for (const name of ['missing', 'bare', 'constructor']) rejected((header + question).replaceAll(':answer', ':' + name))
  for (const body of [question, question.replace('@right#asks', '@left#asks')]) {
    rejected(header.replace('reviewer as right', 'use @right') + body)
  }
  rejected(header.replace('reviewer as left', 'use @left') + question.replace('@right#asks', '@left#asks'))
  const same = ordinary.replace('@left', '@right')
  for (const body of [[same, question], [question, same], [question, question]]) rejected(header + body.join('\n'))
  check(header + question + '\n' + question.replace('@right#asks', '@left#asks'))
})

test('a question is one complete handler, not a step, mapper or refusal branch', () => {
  for (const action of [
    '-> ? -> @right:answer -> @left:review',
    '-> ? -> { change: .change } -> @right:answer',
    '-> { change: .change } -> ? -> @right:answer',
    '$scan -> ? -> @right:answer',
    '-> @left:review -> ? -> @right:answer',
    '-> ? -> @right:answer on Failed -> @left:review',
    '-> @left:review on Failed -> ? -> @right:answer',
  ]) rejected(header + `on @right#asks ( ${action} )`)
  rejected(header + question + ' -> @left:review')
  rejected(header + question.replace('-> ?', '->\n?'))
})
