import test from 'node:test'
import assert from 'node:assert/strict'
import { Program } from '@kalfa/program'
import { Schema } from 'effect'
import { compile, run } from './fom.ts'

const Text = Schema.NonEmptyString
const Comment = Schema.Struct({ id: Text, revision: Text, open: Schema.Boolean })
const Proposal = Schema.Struct({ patch: Text })
const Flag = Schema.Struct({ commentId: Text, reason: Text })
class NeedsDecision extends Schema.TaggedError()('NeedsDecision', { reason: Text }) {}
const terminal = input => ({ input, success: Schema.Boolean, error: Schema.Never })
const program = (name, operations, events = {}) => Program.make(name, { args: {}, outputs: {}, events, operations })
const catalog = {
  pr: program('Feedback', { flag: terminal(Flag), direct: terminal(NeedsDecision),
    copy: terminal(Schema.Struct(Proposal.fields)),
    faulty: { ...terminal(Flag), error: NeedsDecision } }, { commented: Comment }),
  repair: program('Repair', { propose: { input: Comment, success: Proposal, error: NeedsDecision } }),
  checks: program('Checks', { verify: terminal(Proposal), log: terminal(Flag) }),
}
const file = `on @pr#commented (
  $comment -> @repair:propose -> @checks:verify
  on NeedsDecision (
    -> { commentId: $comment.id, reason: .reason }
    -> @pr:flag
  )
)`
const revision = file.replace('$comment.id', '$comment.revision')
const direct = `on @pr#commented ( -> @repair:propose -> @checks:verify on NeedsDecision -> @pr:direct )`
const plan = compile(file, catalog)
const event = (id, revision = 'rev', key = id) => ({
  id: key, source: ['pr', 'commented'], data: { id, revision, open: true },
})
const failure = reason => ({ kind: 'failure', error: new NeedsDecision({ reason }) })
const success = { kind: 'success', value: { patch: 'fix' } }
const ok = { kind: 'success', value: true }
const unknown = { kind: 'unknown' }
const refused = { kind: 'notAccepted' }
const json = value => JSON.parse(JSON.stringify(value))
const crash = () => { throw new Error('interrupted') }

function room() {
  const disk = new Map(), applied = new Map()
  const mapped = [], sends = [], reads = []
  const io = {
    identify: alias => `book-${alias}`,
    load: id => disk.has(id) ? json(disk.get(id)) : undefined,
    save: (id, state) => disk.set(id, json(state)),
    mapped: value => mapped.push(json(value)),
    reply: request => request.target[0] === 'repair' ? failure('decide') : ok,
    async send(request) {
      sends.push(request)
      const answer = io.reply(request)
      if (answer.kind === 'success' || answer.kind === 'failure') {
        assert.ok(!applied.has(request.id), 'same id applied twice')
        applied.set(request.id, answer)
      }
      return answer
    },
    async lookup(request) {
      reads.push(request)
      return applied.get(request.id) ?? unknown
    },
  }
  return { io, mapped, sends, reads, disk, applied }
}

const target = ['pr', 'flag']
function delivered(request, input, endpoint = target) {
  assert.deepEqual(request.target, endpoint)
  assert.equal(request.notebook, `book-${endpoint[0]}`)
  assert.equal(typeof request.id, 'string')
  assert.deepEqual(request.input, input)
}

test('checked slots distinguish the refusal from the event and the success', () => {
  assert.deepEqual(plan.when, ['pr', 'commented'])
  const [first, then] = plan.chain.steps
  assert.equal(first.kind, 'call')
  assert.notEqual(then.id, first.id)
  assert.deepEqual(first.operation, { binding: 'repair', operation: 'propose' })
  const [h] = plan.chain.handlers
  assert.deepEqual(h.source, { tag: 'NeedsDecision', sources: [first.id] })
  assert.equal(plan.input.alias, 'comment')
  assert.equal(new Set([plan.input.id, first.success.id, h.input.id]).size, 3)
  const map = h.chain.steps[0]
  assert.equal(map.kind, 'map')
  assert.equal(map.fields.commentId.source, plan.input.id)
  assert.equal(map.fields.commentId.field, 'id')
  assert.equal(map.fields.reason.source, h.input.id)
  assert.equal(map.fields.reason.field, 'reason')
})

test('reject unavailable reads by name, not merely ill-formed syntax', () => {
  const named = file.replace('-> @checks:verify', '$proposal -> { patch: $proposal.patch } -> @checks:verify')
  compile(named, catalog)
  assert.throws(() => compile(named.replace('.reason', '$proposal.patch'), catalog), /proposal/)
  for (const [from, to, message] of [
    ['.reason', '.revision', /revision/], ['$comment.id', '$comment.patch', /patch/],
    ['$comment.id', '$later.id', /later/], ['.reason', '.toString', /toString/],
    ['-> @checks', '$comment -> @checks'], ['$comment.id', '.reason'],
    ['reason:', 'commentId:'], ['reason:', 'why:'], [', reason: .reason', ''],
    ['.reason', '$comment.open'], ['.reason', '.reason, extra: .reason'],
    ['NeedsDecision', 'Wrong'], ['@pr:flag', '@pr:unknown'], ['@checks:verify', '@pr:flag'],
    ['@checks:verify', '@repair:propose'], ['@pr:flag', '@pr :flag'],
    ['.reason', '.reason.id'], ['.reason', '".reason"'], ['on ', '"on" '],
    ['@pr:flag', '@pr:flag -> @pr:flag'], ['@checks:verify', '@pr:copy'], ['@pr:flag', '@pr:faulty'],
  ]) assert.throws(() => compile(file.replace(from, to), catalog), message ?? Error)
})

test('each file controls fresh and recovered delivery; interleave two lost first replies', async () => {
  for (const [text, key] of [[file, 'id'], [revision, 'revision']]) {
    const { io, sends, reads, mapped } = room()
    const def = compile(text, catalog)
    const a = event('a'), b = event('b', 'other'), c = event('a', 'new', 'c')
    const expected = (e, reason) => ({ commentId: e.data[key], reason })
    for (const source of [['other', 'commented'], ['pr', 'other']]) {
      assert.equal(await run(def, { ...a, source }, io), 'done')
    }
    assert.deepEqual(sends, [])
    assert.equal(await run(def, a, io), 'done')
    delivered(sends[0], a.data, ['repair', 'propose'])
    delivered(sends[1], expected(a, 'decide'))
    const send = io.send
    io.send = async request => { await send(request); return unknown }
    for (const e of [b, c]) {
      io.reply = () => failure(e.id)
      assert.equal(await run(def, e, io), 'pending')
      delivered(sends.at(-1), e.data, ['repair', 'propose'])
    }
    assert.deepEqual(mapped, [expected(a, 'decide')])
    io.send = send
    io.reply = () => ok
    for (const e of [c, b]) {
      assert.equal(await run(compile(text, catalog), e, io), 'done')
      delivered(sends.at(-1), expected(e, e.id))
    }
    assert.equal(await run(def, b, io), 'done')
    assert.deepEqual(reads, [sends[3], sends[2]])
    assert.equal(sends.length, 6)
    assert.deepEqual(mapped, [expected(a, 'decide'), expected(c, 'c'), expected(b, 'b')])
  }
})

const stages = `on @pr#commented (
  $raw -> { id: .revision, revision: .id, open: .open } $sent -> @repair:propose
  $reply -> { commentId: $sent.id, reason: $reply.patch } -> @checks:log
  on NeedsDecision (
    $problem -> { text: $problem.reason, key: $sent.revision }
    $mid -> { commentId: .key, reason: $mid.text }
    -> { commentId: $raw.revision, reason: .reason } -> @pr:flag
  )
)`
test('every map runs in order, then recover the saved terminal request without repeating one', async () => {
  for (const [answer, loseFirst] of [[success, false], [failure('help'), false], [success, true], [failure('help'), true]]) {
    const { io, sends, reads, mapped, applied } = room()
    const e = event('a'), input = { id: 'rev', revision: 'a', open: true }
    const passed = answer.kind === 'success'
    const last = { commentId: 'rev', reason: passed ? 'fix' : 'help' }
    io.reply = req => req.target[0] === 'repair' ? answer : ok
    const send = io.send
    io.send = async req => {
      const result = await send(req)
      return result === ok ? crash() : loseFirst ? unknown : result
    }
    if (loseFirst) assert.equal(await run(compile(stages, catalog), e, io), 'pending')
    await assert.rejects(run(compile(stages, catalog), e, io), /interrupted/)
    delivered(sends[0], input, ['repair', 'propose'])
    delivered(sends[1], last, passed ? ['checks', 'log'] : target)
    const expected = passed ? [input, last] : [input, { text: 'help', key: 'a' }, { commentId: 'a', reason: 'help' }, last]
    assert.deepEqual(mapped, expected)
    // Cut once. Any new send is a failure even if it gets a different request ID.
    io.send = () => assert.fail('recovery must check the terminal answer, not send again')
    assert.equal(await run(compile(stages, catalog), e, io), 'done')
    assert.deepEqual(mapped, expected)
    assert.deepEqual(reads.at(-1), sends[1])
    assert.equal(sends.length, 2)
    assert.equal(applied.size, 2)
  }
})

test('crash before flag save; lookup original answer, map again, never guess after silence', async () => {
  const { io, sends, reads, mapped } = room()
  const e = event('q'), flag = { commentId: 'q', reason: 'decide' }
  const observe = io.mapped
  io.mapped = value => { observe(value); crash() }
  await assert.rejects(run(plan, e, io), /interrupted/)
  assert.deepEqual(mapped, [flag])
  assert.equal(sends.length, 1)
  io.mapped = observe
  io.reply = () => unknown
  assert.equal(await run(compile(file, catalog), e, io), 'pending')
  assert.deepEqual(reads, [sends[0]])
  delivered(sends[1], flag)
  for (let i = 0; i < 2; i++) {
    assert.equal(await run(plan, e, io), 'pending')
    assert.deepEqual(reads.at(-1), sends[1])
    assert.equal(sends.length, 2)
    assert.deepEqual(mapped, [flag, flag])
  }
})

test('a saved request survives a crash on entry to send; a moved recipient cannot answer for it', async () => {
  const { io, sends, reads, mapped, disk, applied } = room()
  const e = event('item')
  const send = io.send, identify = io.identify
  let savedRequest
  io.send = async request => {
    if (request.target[0] === 'repair') return send(request)
    savedRequest = json(request)
    const snapshot = JSON.stringify(disk.get(e.id))
    for (const part of [request.id, request.notebook, ...request.target, ...Object.values(request.input)]) {
      assert.ok(snapshot.includes(JSON.stringify(part)), 'save exact request before send')
    }
    crash()
  }
  await assert.rejects(run(plan, e, io), /interrupted/)
  io.send = () => assert.fail('a saved request must not be sent again after silence')
  io.identify = alias => alias === 'pr' ? 'moved' : identify(alias)
  assert.equal(await run(plan, e, io), 'pending')
  assert.ok(!reads.some(r => r.target[0] === 'pr'))
  io.identify = identify
  assert.equal(await run(compile(file, catalog), e, io), 'pending')
  assert.deepEqual(reads.at(-1), savedRequest)
  applied.set(savedRequest.id, ok)
  assert.equal(await run(plan, e, io), 'done')
  assert.equal(sends.length, 1)
  assert.deepEqual(mapped, [{ commentId: 'item', reason: 'decide' }])
})

test('direct success respects a different actor and operation', async () => {
  const { io, sends, mapped } = room()
  io.reply = req => req.target[0] === 'repair' ? success : ok
  const actors = { ...catalog, gate: program('Gate', { audit: terminal(Proposal) }) }
  const def = compile(direct.replace('@checks:verify', '@gate:audit'), actors)
  assert.equal(await run(def, event('item'), io), 'done')
  delivered(sends[1], success.value, ['gate', 'audit'])
  assert.deepEqual(mapped, [])
})

test('explicit refusal permits one resend only to the pinned notebook, including direct errors', async () => {
  for (const text of [revision, direct]) {
    const { io, sends, mapped, reads } = room()
    const e = event('a'), input = text === direct ? failure('why').error : { commentId: 'rev', reason: 'why' }
    io.reply = req => req.target[0] === 'repair' ? failure('why') : refused
    const resume = () => run(compile(text, catalog), e, io)
    assert.equal(await resume(), 'pending')
    delivered(sends[1], input, ['pr', text === direct ? 'direct' : 'flag'])
    const identify = io.identify
    io.identify = alias => alias === 'pr' ? 'other' : identify(alias)
    assert.equal(await resume(), 'pending')
    assert.equal(sends.length, 2)
    io.identify = identify
    io.reply = () => unknown
    assert.equal(await resume(), 'pending')
    assert.deepEqual(sends[2], sends[1])
    assert.equal(await resume(), 'pending')
    assert.deepEqual(reads.at(-1), sends[1])
    if (text === direct) for (const req of [sends[1], sends[2], reads.at(-1)]) assert.ok(req.input instanceof NeedsDecision)
    assert.equal(sends.length, 3)
    assert.deepEqual(mapped, text === direct ? [] : [input])
  }
})
