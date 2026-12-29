import test from 'node:test'
import assert from 'node:assert/strict'
import { Schema } from 'effect'
import { check, run } from './flow.ts'

const Input = Schema.Struct({ key: Schema.String })
const Result = Schema.Struct({ revision: Schema.String })
class Stop extends Schema.TaggedError()('Stop', { reason: Schema.String }) {}
class Other extends Schema.TaggedError()('Stop', { reason: Schema.String }) {}
const route = {
  when: ['feed', 'changed'], call: ['maker', 'build'], then: ['gate', 'take'],
  onError: [Stop, 'inbox', 'take'],
}
const declaration = (operations, events = {}) => ({ args: {}, outputs: {}, operations, events })
const build = { input: Input, success: Result, error: Stop }
const take = { input: Result, success: Input, error: Schema.Never }
const catalog = {
  feed: declaration({}, { changed: Input, unused: Result }),
  maker: declaration({ build }), gate: declaration({ take }),
  inbox: declaration({ take: { ...take, input: Stop } }),
}
const event = { id: 'a:/1', source: ['feed', 'changed'], data: { key: 'same' } }
const fresh = { ...event, id: 'a:/1:then' }
const unknown = { kind: 'unknown' }
const success = { kind: 'success', value: { revision: 'r1' } }
const failure = { kind: 'failure', error: new Stop({ reason: 'ambiguous' }) }
const ack = { kind: 'success', value: { key: 'ignored' } }

test('validate selected endpoints and borrowed schemas before IO; filter both source fields', async () => {
  check(route, catalog)
  const touched = []
  const unexpected = () => { touched.push('IO'); throw Error('unexpected IO') }
  const io = { identify: unexpected, load: unexpected, save: unexpected, send: unexpected, lookup: unexpected }
  for (const [wiring, programs] of [
    [{ when: ['feed', 'missing'] }], [{ call: ['maker', 'missing'] }],
    [{ then: ['absent', 'take'] }], [{ onError: [Stop, 'inbox', 'missing'] }],
    [{ onError: undefined }], [{ onError: [Other, 'inbox', 'take'] }],
    [{}, { feed: declaration({}, { changed: Schema.Struct({ key: Schema.String }) }) }],
    [{}, { maker: declaration({ build: { ...build, error: Other } }) }],
    [{}, { gate: declaration({ take: { ...take, input: Schema.Struct({ revision: Schema.String }) } }) }],
    [{}, { inbox: declaration({ take: { ...take, input: Other } }) }],
    [{}, { gate: declaration({ take: { ...take, error: Stop } }) }],
    [{}, { inbox: declaration({ take: { ...take, input: Stop, error: Stop } }) }],
  ]) {
    const args = [{ ...route, ...wiring }, { ...catalog, ...programs }]
    assert.throws(() => check(...args))
    await assert.rejects(async () => run(...args, event, io))
  }
  for (const source of [['other', 'changed'], ['feed', 'unused']]) {
    assert.equal(await run(route, catalog, { ...event, source }, io), 'done')
  }
  assert.deepEqual(touched, [])
})

// Host replies survive a dropped connection independently of the caller's JSON journal.
function host(terminal = ack) {
  const books = { feed: 'src', maker: 'm:/0', gate: 'shared', inbox: 'shared' }
  const journal = new Map(), replies = new Map(), sent = [], looked = []
  async function play(occurrence, reply, disconnect = false) {
    const seen = new Set()
    let disconnected = false
    const io = {
      identify: alias => books[alias],
      load: id => journal.has(id) ? JSON.parse(journal.get(id)) : undefined,
      save: (id, value) => journal.set(id, JSON.stringify(value)),
      async send(request) {
        sent.push(request)
        assert.equal(typeof request.id, 'string')
        assert.ok(request.id.length && !replies.has(request.id), 'new request ID')
        assert.equal(request.notebook, books[request.target[0]])
        const answer = request.target[0] === 'maker' ? reply : terminal
        replies.set(request.id, answer)
        if (disconnect) {
          disconnected = true
          throw Error('reply lost')
        }
        return answer
      },
      async lookup(request) {
        looked.push(request.id)
        assert.deepEqual(request, sent.find(r => r.id === request.id))
        assert.ok(!seen.has(request.id), 'one lookup per leg per run')
        seen.add(request.id)
        return disconnected ? unknown : replies.get(request.id)
      },
    }
    try {
      return await run(route, catalog, structuredClone(occurrence), io)
    } catch (error) {
      if (!disconnected) throw error
    }
  }
  return { books, replies, sent, looked, play }
}

for (const [answer, target, input] of [
  [success, route.then, success.value], [failure, ['inbox', 'take'], failure.error],
]) {
  test(`${answer.kind}: recover both lost replies across an intervening identical event`, async () => {
    const { play, sent, looked, replies } = host()
    await play(event, answer, true)
    assert.equal(sent.length, 1)
    assert.deepEqual(sent[0].target, route.call)
    assert.deepEqual(sent[0].input, event.data)
    assert.equal(await play(fresh, { kind: 'success', value: { revision: 'r2' } }), 'done')
    assert.equal(sent.length, 3)
    assert.deepEqual(sent[2].input, { revision: 'r2' })

    await play(event, unknown, true)
    assert.equal(sent.length, 4)
    assert.ok(looked.includes(sent[0].id))
    assert.deepEqual(sent[3].target, target)
    assert.deepEqual(sent[3].input, input)
    if (answer === failure) assert.ok(sent[3].input instanceof Stop)

    replies.set(sent[3].id, unknown)
    assert.equal(await play(event, unknown), 'pending')
    replies.set(sent[3].id, ack)
    assert.equal(await play(event, unknown), 'done')
    assert.ok(looked.includes(sent[3].id))
    const count = looked.length
    assert.equal(await play(event, unknown), 'done')
    assert.equal(looked.length, count)
    assert.equal(sent.length, 4)
  })

  test(`${answer.kind}: pin the terminal notebook before the branch is known`, async () => {
    const { play, books, replies, sent } = host()
    assert.equal(await play(event, unknown), 'pending')
    assert.equal(sent.length, 1)
    replies.set(sent[0].id, answer)
    books[target[0]] = 'replacement'
    assert.equal(await play(event, unknown), 'pending')
    assert.equal(sent.length, 1)
    assert.equal(await play(fresh, answer), 'done')
    assert.equal(sent.length, 3)
    assert.deepEqual(sent[2].target, target)
    assert.equal(sent[2].notebook, 'replacement')
  })
}

test('an unknown terminal send stays pending and cannot follow a rebound alias', async () => {
  const { play, books, replies, sent } = host(unknown)
  assert.equal(await play(event, success), 'pending')
  assert.equal(sent.length, 2)
  replies.set(sent[1].id, ack)
  books.gate = 'different'
  assert.equal(await play(event, success), 'pending')
  assert.equal(sent.length, 2)
})

test('unconfirmed primary never resubmits or follows a rebound alias', async () => {
  const { play, books, replies, sent, looked } = host()
  await play(event, unknown, true)
  assert.equal(await play(event, unknown), 'pending')
  assert.equal(sent.length, 1)
  assert.ok(looked.includes(sent[0].id))
  replies.set(sent[0].id, success)
  books.maker = 'different'
  assert.equal(await play(event, unknown), 'pending')
  assert.equal(sent.length, 1)
})

for (const [answer, selected, unused] of [
  [success, 'gate', 'inbox'], [failure, 'inbox', 'gate'],
]) {
  test(`${answer.kind}: rebinding only the unused branch does not block recovery`, async () => {
    const { books, play, sent } = host()
    books.inbox = 'desk:/1'
    await play(event, answer, true)
    books[unused] = 'moved:/2'
    assert.equal(await play(event, unknown), 'done')
    assert.equal(sent.length, 2)
    assert.deepEqual(sent[1].target, [selected, 'take'])
    assert.equal(sent[1].notebook, books[selected])
    assert.deepEqual(sent[1].input, answer.value ?? answer.error)
  })
}

test('one recipient can handle both branches under different operation names', async () => {
  const wiring = { ...route, onError: [Stop, 'gate', 'escalate'] }
  const programs = { ...catalog, gate: declaration({ take, escalate: catalog.inbox.operations.take }) }
  const sent = []
  const saved = new Map()
  const io = {
    identify: alias => alias,
    load: id => saved.has(id) ? JSON.parse(saved.get(id)) : undefined,
    save: (id, value) => saved.set(id, JSON.stringify(value)),
    async send(request) {
      sent.push(request)
      return sent.length === 1 ? failure : ack
    },
    async lookup() { return unknown },
  }
  assert.equal(await run(wiring, programs, event, io), 'done')
  assert.equal(sent.length, 2)
  assert.deepEqual(sent[1].target, ['gate', 'escalate'])
  assert.deepEqual(sent[1].input, failure.error)
})

test('completed work stays done after a recipient moves', async () => {
  const { books, play, sent, looked } = host()
  assert.equal(await play(event, success), 'done')
  books.gate = 'new:/gate'
  const count = looked.length
  assert.equal(await play(event, unknown), 'done')
  assert.equal(looked.length, count)
  assert.equal(sent.length, 2)
})
