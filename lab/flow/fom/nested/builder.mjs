import assert from 'node:assert/strict'

const success = {kind: 'success', value: true}

export async function check(run) {
  await history(run, 'desk', 'night', {night: 'src', day: 'docs'})
  await history(run, 'queue', 'day', {night: 'docs', day: 'src'})
}

async function history(run, alias, target, scopes) {
  const first = {id: '41', url: 'local/41', revision: 'abc', body: 'Fix this'}
  const second = {id: '73', url: 'local/73', revision: 'def', body: 'Update test'}
  const submit = `@${alias}:submit`
  const flags = '--id 41 --url local/41 --revision abc --body "Fix this"'
  const repeat = `${submit} ${flags}`
  const plan = [
    [`@${target}:receive ${flags}`],
    [repeat, first],
    [alias === 'desk' ? `${submit} --id 41 --url local/41 --revision abc` : `${submit} ${flags} --id 42`],
    [`${submit} --body "Update test" --revision def --id 73 --url local/73`, second],
    ['answers'],
    [`@${alias}:receive ${flags}`],
    ['restart'],
    ['answers'],
    [alias === 'desk' ? `@pr:receive ${flags}` : `@desk:submit ${flags}`],
    [repeat, first],
    [alias === 'desk' ? `${submit} ${flags} --extra bad` : `@night:receive ${flags}`],
    ['answers']
  ]
  const steps = plan.map(([line]) => line.startsWith('@') ? {call: line} : line)
  const frames = await run({alias, scopes, target, steps})
  assert.ok(Array.isArray(frames))
  assert.equal(frames.length, plan.length)

  const attempts = [], events = [], patches = [], checks = []
  const sends = new Map(), answers = [], outer = new Set()
  for (const [i, [line, input]] of plan.entries()) {
    const frame = frames[i]
    assert.ok(frame && Array.isArray(frame.attempts), `attempts at step ${i + 1}`)
    let reply
    if (input) {
      reply = success
      const request = frame.attempts[attempts.length]?.request
      assert.equal(typeof request, 'string')
      assert.ok(!sends.has(request), 'each submission needs a fresh send')
      sends.set(request, input)
      attempts.push({method: 'send', child: target, request, input})
      events.push({child: target, input})
      const patch = {revision: input.revision, problem: input.body, intent: 'fix', scope: scopes[target]}
      patches.push({child: target, input: patch})
      checks.push({child: target, input: {...patch, repository: 'ink'}})
    } else if (line === 'answers') {
      assert.ok(Array.isArray(frame.reply))
      // Bind public IDs only on first observation; inner IDs belong to a separate namespace.
      while (answers.length < events.length) {
        const index = answers.length
        const request = frame.reply[index]?.request
        assert.equal(typeof request, 'string')
        assert.ok(!outer.has(request), 'each submission needs a fresh public request')
        outer.add(request)
        answers.push({actor: alias, operation: 'submit', request, input: events[index].input, reply: success})
      }
      reply = answers
      const pending = new Map(sends)
      for (const attempt of frame.attempts.slice(attempts.length)) {
        const request = attempt?.request
        assert.ok(pending.has(request), 'unexpected or repeated lookup')
        attempts.push({method: 'lookup', child: target, request, input: pending.get(request)})
        pending.delete(request)
      }
      assert.equal(pending.size, 0, 'missing lookup')
    } else if (line === 'restart') {
      reply = null
    } else {
      const message = frame.reply?.message
      assert.ok(typeof message === 'string' && message.length > 0)
      reply = {kind: 'error', message}
      if (Object.hasOwn(frame.reply, 'column')) {
        assert.equal(typeof frame.reply.column, 'number')
        reply.column = frame.reply.column
      }
    }
    assert.deepStrictEqual(frame, {reply, attempts, events, patches, checks}, `${alias} step ${i + 1}: ${line}`)
  }
}
