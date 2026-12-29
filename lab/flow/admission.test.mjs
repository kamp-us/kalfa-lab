import test from 'node:test'
import assert from 'node:assert/strict'
import { Schema } from 'effect'
import { run } from './flow.ts'

const Comment = Schema.Struct({ text: Schema.String })
const Proposal = Schema.Struct({ revision: Schema.String })
class NeedsDecision extends Schema.TaggedError()('NeedsDecision', { reason: Schema.String }) {}
const program = (operations, events = {}) => ({ args: {}, outputs: {}, operations, events })
const terminal = input => ({ input, success: Proposal, error: Schema.Never })
const catalog = {
  pr: program({}, { commented: Comment }),
  repair: program({ propose: { input: Comment, success: Proposal, error: NeedsDecision } }),
  checks: program({ verify: terminal(Proposal) }),
  desk: program({ flag: terminal(NeedsDecision) }),
}
const route = {
  when: ['pr', 'commented'], call: ['repair', 'propose'], then: ['checks', 'verify'],
  onError: [NeedsDecision, 'desk', 'flag'],
}
const event = { id: 'comment-1', source: route.when, data: { text: 'repair' } }
const success = { kind: 'success', value: { revision: 'abc' } }
const failure = { kind: 'failure', error: new NeedsDecision({ reason: 'ambiguous' }) }
const rejected = { kind: 'notAccepted' }
const unknown = { kind: 'unknown' }
const crash = new Error('send interrupted')

for (const [target, input, primary] of [
  [route.call, event.data, success],
  [route.then, success.value, success],
  [route.onError.slice(1), failure.error, failure],
]) {
  const alias = target[0]
  const first = alias === 'repair' ? [alias] : ['repair', alias]
  const finish = alias === 'repair' ? ['checks'] : []

  function fixture() {
    let checkpoint, id
    return async function step(reply, expectedSends, { moved = false, found = unknown } = {}) {
      const sends = []
      function answer(request, sending) {
        const name = request.target[0]
        if (sending) sends.push(name)
        if (name !== alias) return name === 'repair' ? primary : success
        id ??= request.id
        assert.ok(typeof id === 'string' && id.length > 0)
        assert.equal(request.id, id)
        assert.equal(request.notebook, `original-${alias}`)
        assert.deepEqual(request.target, target)
        assert.deepEqual(request.input, input)
        if (alias === 'desk') assert.ok(request.input instanceof NeedsDecision)
        if (!sending) return found
        if (reply === crash) throw crash
        if (reply === success) found = success
        return reply
      }
      const status = await run(route, catalog, event, {
        identify: name => moved && name === alias ? 'replacement' : `original-${name}`,
        save: (_, value) => { checkpoint = JSON.stringify(value) },
        load: () => checkpoint === undefined ? undefined : JSON.parse(checkpoint),
        send: async request => answer(request, true),
        lookup: async request => answer(request, false),
      }).catch(error => {
        if (error !== crash) throw error
        return 'pending'
      })
      assert.deepEqual(sends, expectedSends)
      assert.equal(status, reply === success || found === success ? 'done' : 'pending')
    }
  }

  test(`${alias}: each confirmed rejection permits one later send`, async () => {
    const step = fixture()
    await step(rejected, first)
    await step(rejected, [alias])
    await step(success, [alias, ...finish])
  })

  test(`${alias}: rejection does not authorize following a moved alias`, async () => {
    const step = fixture()
    await step(rejected, first)
    await step(unknown, [], { moved: true })
  })

  for (const outcome of [unknown, crash]) {
    test(`${alias}: ${outcome.kind ?? 'interruption'} on resend leaves only lookup`, async () => {
      const step = fixture()
      await step(rejected, first)
      await step(outcome, [alias])
      await step(unknown, [])
      await step(unknown, finish, { found: success })
    })
  }
}

function restartable() {
  let saved
  return {
    identify: () => 'shared-notebook',
    save: (_, value) => { saved = JSON.stringify(value) },
    load: () => saved === undefined ? undefined : JSON.parse(saved),
    lookup: async () => unknown,
  }
}

test('resend permission is already spent at dispatch, even before any catch or finally', async () => {
  const io = restartable()
  const invoke = () => run(route, catalog, event, io)
  let atDispatch
  io.send = async () => rejected
  assert.equal(await invoke(), 'pending')
  io.send = async () => { atDispatch = io.load(); return unknown }
  assert.equal(await invoke(), 'pending')
  assert.ok(atDispatch !== undefined)
  io.save(event.id, atDispatch)
  let resubmitted = false
  io.send = async () => { resubmitted = true; return unknown }
  assert.equal(await invoke(), 'pending')
  assert.equal(resubmitted, false)
})

test('a primary rejection cannot unpin the independently moved error recipient', async () => {
  const io = restartable()
  io.send = async () => rejected
  assert.equal(await run(route, catalog, event, io), 'pending')
  io.identify = name => name === 'desk' ? 'replacement' : 'shared-notebook'
  const sends = []
  io.lookup = async request => request.target[0] === 'repair' && sends.length ? failure : unknown
  io.send = async request => {
    sends.push(request.target)
    return request.target[0] === 'repair' ? failure : success
  }
  assert.equal(await run(route, catalog, event, io), 'pending')
  if (sends.length) assert.deepEqual(sends, [route.call])
})
