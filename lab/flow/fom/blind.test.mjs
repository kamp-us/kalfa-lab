import test from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual as equal } from 'node:util'
import { Program } from '@kalfa/program'
import { Schema as S } from 'effect'
import { compile, run } from './fom.ts'

const text = S.NonEmptyString, Comment = S.Struct({ id: text, revision: text })
const Reply = S.Struct({ token: text }), Flag = S.Struct({ commentId: text, reason: text })
class NeedsDecision extends S.TaggedError('NeedsDecision')('NeedsDecision', { reason: text }) {}
class Declined extends S.TaggedError('Declined')('Declined', { reason: text }) {}
const terminal = input => ({ input, success: S.Boolean, error: S.Never })
const program = (name, operations, events = {}) => Program.make(name, { args: {}, outputs: {}, events, operations })
const catalog = (flag = Flag, first = Comment, last = Reply) => ({
  pr: program('Feedback', { flag: terminal(flag) }, { commented: Comment }),
  repair: program('Repair', { propose: { input: first, success: Reply, error: NeedsDecision } }),
  verifier: program('Verifier', { verify: terminal(last) })
})
const base = `on @pr#commented (
  $comment -> @repair:propose
           -> @verifier:verify
  on NeedsDecision (
    -> { commentId: $comment.id, reason: .reason }
    -> @pr:flag
  )
)`
const direct = `on @pr#commented (
  -> @repair:propose
  -> @verifier:verify
  on NeedsDecision -> @pr:flag
)`
const edited = `on @inbox#posted (
  $raw_2 -> { prev: .id, item: .revision }
  $mid -> { id: .item, revision: .prev }
  $sent -> @editor:submit
  $proof19 -> { tag: .token, original: $sent.id }
  $work -> { revision: $proof19.token, id: $work.original }
  -> @gate:check
  on Declined (
    $fault -> { why: .reason, was: $mid.prev, now: $raw_2.revision, sent: $sent.revision }
    -> { reason: $fault.reason, commentId: .was }
    -> @inbox:notify
  )
)`
const custom = {
  inbox: program('Mailbox', { notify: terminal(Flag) }, { posted: Comment }),
  editor: program('Editor', { submit: { input: Comment, success: Reply, error: Declined } }),
  gate: program('Gate', { check: terminal(Comment) })
}
const copy = x => JSON.parse(JSON.stringify(x))
const event = n => ({ id: `entry/${n}`, source: ['pr','commented'], data: { id: `id-${n}`, revision: `rev-${n}` } })
const a = event(1), b = event(2), reason = e => `refusal:${e.id}`
const propose = ['repair','propose'], verify = ['verifier','verify'], flag = ['pr','flag']
const ask = e => [propose, e.data], result = e => ({ commentId: e.data.id, reason: reason(e) })
const success = value => ({ kind: 'success', value })
const contains = (tree, part) => equal(tree, part) || !!tree && typeof tree === 'object' && Object.values(tree).some(v => contains(v, part))

// A trace mixes synchronous map observations (records) and send attempts ([target,input]).
function job(source = base, programs = catalog(), inspect = () => {}) {
  const disk = new Map(), issued = new Map(), applied = new Map(), seen = new Set()
  let definition = compile(source, programs)
  inspect(definition)
  return async (e, expected, { cut, read, changed, approve, quiet, absent = 'unknown' } = {}) => {
    if (seen.has(e.id)) definition = compile(source, programs)
    seen.add(e.id)
    const trace = [], reads = [], stop = new Error('power cut'), before = disk.get(e.id)
    const book = alias => `notebook:${alias}:${alias === changed ? 2 : 1}`
    const key = target => JSON.stringify([e.id, target])
    const selection = expected.find(x => !Array.isArray(x) && 'commentId' in x)
    const check = (request, saved) => {
      const { target, notebook, id, input } = copy(request)
      assert.equal(typeof id, 'string')
      for (const part of [target, notebook, id, input]) assert.ok(contains(saved, part), `not durable: ${JSON.stringify(part)}`)
      const snapshot = { target, notebook, id, input }
      if (issued.has(key(target))) assert.deepEqual(snapshot, issued.get(key(target)))
      else {
        for (const prior of issued.values()) assert.notEqual(id, prior.id)
        issued.set(key(target), snapshot)
      }
      return snapshot
    }
    const io = {
      identify: book,
      load: id => disk.has(id) ? copy(disk.get(id)) : undefined,
      save(id, checkpoint) {
        assert.equal(id, e.id)
        const saved = copy(checkpoint)
        disk.set(id, saved)
        if (selection && contains(saved, flag) && contains(saved, book('pr')) && contains(saved, selection)) {
          assert.ok(trace.some(x => equal(x, selection)), 'must observe evaluation before saving request')
          if (cut === 'saved') throw stop
        }
      },
      mapped(value) { trace.push(copy(value)); if (cut === 'mapped') throw stop },
      async send(request) {
        trace.push(copy([request.target, request.input]))
        const {target, notebook, id} = check(request, disk.get(e.id))
        assert.equal(notebook, book(target[0]))
        assert.ok(!applied.has(id))
        const last = trace.length === expected.length
        if (last && cut === 'notAccepted') return { kind: cut }
        const first = ['propose','submit'].includes(target[1]), ErrorType = target[1] === 'submit' ? Declined : NeedsDecision
        const answer = !first ? success(true) : approve ? success({token: 'proof'}) : {kind: 'failure', error: new ErrorType({reason: reason(e)})}
        applied.set(id, answer)
        if (last && cut === 'lost') throw stop
        return last && cut === 'unknown' ? {kind: cut} : answer
      },
      async lookup(request) {
        const unobserved = !issued.has(key(request.target))
        const {target, id, notebook, input} = check(request, before ?? disk.get(e.id))
        if (unobserved && read === flag) assert.deepEqual([target,notebook,input], [flag,book('pr'),result(e)])
        reads.push(target)
        return applied.get(id) ?? {kind: absent}
      }
    }
    const attempt = run(definition, copy(e), io)
    if (['lost','mapped','saved'].includes(cut)) await assert.rejects(attempt, err => err === stop)
    else assert.equal(await attempt, cut ? 'pending' : 'done')
    assert.deepEqual(trace, expected)
    if (read) assert.ok(reads.some(t => equal(t, read)), `lookup ${read}`)
    if (quiet) assert.deepEqual(reads, [])
  }
}

for (const [field, why] of [['id','reason'], ['revision','reason'], ['id','revision']]) {
  test(`select ${field} / ${why} fresh, after refusal loss and after flag loss`, async () => {
    const source = base.replace('$comment.id', `$comment.${field}`).replace('.reason', why === 'reason' ? '.reason' : '$comment.revision')
    const mapped = e => ({ commentId: e.data[field], reason: why === 'reason' ? reason(e) : e.data.revision })
    const play = job(source, catalog(), ({when, input, chain}) => {
      assert.deepEqual(when, a.source)
      assert.equal(input.alias?.replace(/^\$/, ''), 'comment')
      const [first, next] = chain.steps, [handler] = chain.handlers
      const [map, end] = handler.chain.steps
      assert.deepEqual([chain.steps.length, chain.handlers.length, handler.chain.steps.length], [2,1,2])
      assert.deepEqual([first,next,map,end].map(s => s.kind), ['call','call','map','call'])
      assert.deepEqual([first,next,end].map(s => [s.operation.binding,s.operation.operation]), [propose,verify,flag])
      assert.equal(handler.source.tag, 'NeedsDecision')
      assert.deepEqual(handler.source.sources, [first.id])
      for (const x of [input,first,first.success,next.success,handler.input,map.output,end.success]) assert.equal(typeof x.id, 'string')
      assert.notEqual(input.id, handler.input.id)
      assert.deepEqual(Object.keys(map.fields).sort(), ['commentId','reason'])
      const {commentId,reason} = map.fields
      assert.deepEqual([commentId.source,commentId.field,reason.source,reason.field], [input.id,field,why === 'reason' ? handler.input.id : input.id,why])
    })
    await play(a, [ask(a)], {cut:'lost'})
    await play(b, [ask(b), mapped(b), [flag,mapped(b)]])
    await play(a, [mapped(a), [flag,mapped(a)]], {read:propose, cut:'lost', changed:'pr'})
    await play(a, [], {read:flag, changed:'pr'})
    await play(a, [], {quiet:true})
    const repeat = {...event(3), data:a.data}, ok = event(4)
    await play(repeat, [ask(repeat), mapped(repeat), [flag,mapped(repeat)]])
    await play(ok, [ask(ok), [verify,{token:'proof'}]], {approve:true})
  })
}

test('crash in evaluation: recover this comment and refusal, not the intervening ones', async () => {
  const play = job()
  await play(a, [ask(a),result(a)], {cut:'mapped'})
  await play(b, [ask(b),result(b),[flag,result(b)]])
  await play(a, [result(a),[flag,result(a)]])
})
test('saved but unsent: neither silence nor lookup notAccepted authorizes a send', async () => {
  const play = job()
  await play(a, [ask(a),result(a)], {cut:'saved'})
  await play(a, [], {read:flag, cut:'pending'})
  await play(a, [], {read:flag, cut:'pending', absent:'notAccepted'})
  await play(a, [], {cut:'pending'})
})
test('unknown send was applied: recover by lookup', async () => {
  const play = job()
  await play(a, [ask(a),result(a),[flag,result(a)]], {cut:'unknown'})
  await play(a, [], {cut:'pending',changed:'pr'})
  await play(a, [], {read:flag})
})
test('first send refused by transport: retry it, then pin the current flag recipient', async () => {
  const play = job()
  await play(a, [ask(a)], {cut:'notAccepted'})
  await play(a, [ask(a),result(a),[flag,result(a)]], {changed:'pr'})
})
test('explicit nonacceptance: no redirection; retry exactly the pinned request', async () => {
  const play = job()
  await play(a, [ask(a),result(a),[flag,result(a)]], {cut:'notAccepted'})
  await play(a, [], {cut:'pending', changed:'pr'})
  await play(a, [[flag,result(a)]], {cut:'lost'})
  await play(a, [], {read:flag})
})
test('legacy direct refusal, direct success, unrelated events', async () => {
  const play = job(direct, catalog(NeedsDecision))
  await play({...event(3),source:['pr','opened']}, [], {quiet:true})
  await play({...event(4),source:['other','commented']}, [], {quiet:true})
  await play(a, [ask(a)], {cut:'lost'})
  await play(a, [[flag,{_tag:'NeedsDecision',reason:reason(a)}]], {read:propose})
  await play(b, [ask(b),[verify,{token:'proof'}]], {approve:true})
})
test('renamed, consecutive maps before each call; resume both branches', async () => {
  const source = ['inbox','posted']
  const play = job(edited, custom, ({when,input,chain}) => {
    const [mid,sent,call,work,finish] = chain.steps, [handler] = chain.handlers
    const [detail,report] = handler.chain.steps
    assert.deepEqual(when, source)
    assert.deepEqual(chain.steps.map(s => s.kind), ['map','map','call','map','map','call'])
    assert.deepEqual(handler.source.sources, [call.id])
    assert.equal(work.fields.original.source, sent.output.id)
    assert.equal(finish.fields.revision.source, call.success.id)
    const {why,was,now} = detail.fields
    assert.deepEqual([why.source,was.source,now.source], [handler.input.id,mid.output.id,input.id])
    assert.equal(report.fields.commentId.source, detail.output.id)
    assert.equal(report.fields.reason.source, handler.input.id)
  })
  const x = {...a,source}, y = {...b,source}, submit = ['editor','submit'], check = ['gate','check'], notify = ['inbox','notify']
  const start = ({data:{id,revision}}) => [{prev:id,item:revision},{id:revision,revision:id},[submit,{id:revision,revision:id}]]
  const checked = {revision:'proof',id:y.data.revision}
  await play(x, start(x), {cut:'lost'})
  await play(y, [...start(y),{tag:'proof',original:y.data.revision},checked,[check,checked]], {approve:true,cut:'lost'})
  await play(x, [{why:reason(x),was:x.data.id,now:x.data.revision,sent:x.data.id},result(x),[notify,result(x)]], {read:submit,cut:'lost'})
  await play(y, [], {read:check})
  await play(x, [], {read:notify})
})

const twin = () => S.Struct({id:text, revision:text})
const change = (from,to) => base.replace(from,to)
for (const [label, source, name, programs] of [
  ['reply on failure', edited.replace('$mid.prev','$proof19.token').replace('$mid ->','->'), 'proof19', custom],
  ['later map on failure', edited.replace('$mid.prev','$work.original').replace('$mid ->','->'), 'work', custom],
  ['future alias', edited.replace('.revision }','$sent.id }'), 'sent', custom],
  ['not immediate', edited.replace('.was }','.reason }'), 'reason', custom],
  ['unknown alias', change('.reason','$ghost.reason'), 'ghost'],
  ['unknown named field', change('$comment.id','$comment.missing'), 'missing'],
  ['unknown error field', change('.reason','.typo'), 'typo'],
  ['shadow', change('-> {','$comment -> {')],
  ['unused', change('$comment.id','.reason')],
  ['unused mapped name', change('-> @pr:flag','$unused -> @pr:flag')],
  ['duplicate', change('.reason','.reason, reason: $comment.id')],
  ['empty', change('commentId: $comment.id, reason: .reason',''), 'Invalid name }'],
  ['extra', change('.reason','.reason, plus: .reason')],
  ['missing', change(', reason: .reason','')],
  ['type', base, null, catalog(S.Struct({commentId:text,reason:S.String}))],
  ['pre-call type', edited, null, {...custom, editor:program('Editor',{submit:{input:S.Struct({id:text,revision:S.Boolean}),success:Reply,error:Declined}})}],
  ['direct first identity', base, null, catalog(Flag,twin())],
  ['direct second identity', base, null, catalog(Flag,Comment,S.Struct({token:text}))],
  ['direct error identity', direct, null, catalog(S.Struct({_tag:S.Literal('NeedsDecision'),reason:text}))],
  ['wrong tag', change('NeedsDecision','Other')],
  ['wrong operation', change(':flag',':ignore')],
  ['wrong binding', change('@verifier','@missing')],
  ['wrong event', change('#commented','#absent')],
  ['chained read', change('.reason','.reason.id')],
  ['missing failure handler', base.slice(0, base.indexOf('on NeedsDecision')) + ')', 'Unhandled'],
  ['trailing map', change('-> @pr:flag','-> @pr:flag\n    -> { id: $comment.id }')],
  ['call after handler', base.slice(0,-1) + '  -> @verifier:verify\n)']
]) test(`reject ${label}`, () => {
  const declarations = programs ?? catalog()
  assert.throws(() => compile(source, declarations), e => e instanceof Error && (!name || e.message.includes(name)))
})
