import assert from 'node:assert/strict'

function fresh(value, seen, label) {
  assert.equal(typeof value, 'string', label)
  assert.ok(value.length > 0 && !seen.has(value), `expected a fresh ${label}`)
  seen.add(value)
  return value
}

function verify({ alias, target, steps }, frames) {
  assert.ok(Array.isArray(frames))
  assert.equal(frames.length, steps.length)
  const questions = new Set(), changes = new Set()
  const outer = new Set(), inner = new Set()
  const scans = [], open = [], history = [], sends = [], applied = []
  const batches = []
  let attemptCount = 0
  const operation = 'resolve'

  for (const [i, step] of steps.entries()) {
    const frame = frames[i]
    const where = `${alias} step ${i}: ${JSON.stringify(step)}`
    assert.ok(frame && Array.isArray(frame.attempts), where)
    const { reply, attempts } = frame
    if (step === 'restart') {
      assert.equal(reply, null, where)
    } else if (step === 'answers') {
      assert.ok(Array.isArray(reply), where)
      for (const [j, entry] of history.entries()) {
        entry.request ??= fresh(reply[j]?.request, outer, 'public request')
      }
      assert.deepEqual(reply, history, where)
      batches.push(sends.map(send => ({ ...send, method: 'lookup' })))
      attemptCount += sends.length
    } else if ('scan' in step) {
      assert.equal(reply, null, where)
      const actual = frame.open?.[open.length]
      const id = fresh(actual?.id, questions, 'question id')
      const change = fresh(actual?.data?.change, changes, 'change')
      const data = { path: `./exports/${step.scan}.wav`, change }
      const question = { id, actor: alias, operation, data }
      scans.push(question)
      open.push(question)
    } else {
      const question = scans[step.answer]
      const index = open.indexOf(question)
      if (step.wrong || step.decision === 'bad' || index < 0) {
        assert.equal(reply?.kind, 'error', where)
        assert.equal(typeof reply.message, 'string', where)
        assert.ok(reply.message.length > 0, where)
        if ('column' in reply) assert.equal(typeof reply.column, 'number', where)
      } else {
        open.splice(index, 1)
        const input = { change: question.data.change, decision: step.decision }
        const success = { kind: 'success', value: input }
        assert.deepEqual(reply, success, where)
        history.push({ actor: alias, operation, input, reply: success })
        const request = fresh(attempts[attemptCount]?.request, inner, 'native request')
        const send = { method: 'send', child: target, request, input }
        sends.push(send)
        batches.push([send])
        attemptCount++
        applied.push({ child: target, input })
      }
    }
    assert.deepEqual(frame.open, open, where)
    assert.deepEqual(frame.applied, applied, where)
    assert.equal(attempts.length, attemptCount, where)
    // Only lookups belonging to the same inspection may trade places.
    let offset = 0
    for (const batch of batches) {
      const actual = attempts.slice(offset, offset + batch.length)
      for (const expected of batch) {
        assert.deepEqual(actual.find(a => a?.request === expected.request), expected, where)
      }
      offset += batch.length
    }
  }
}

export async function check(run) {
  for (const [alias, target, scan, route, mismatch] of [
    ['desk', 'right', 'a', 'private', 'change'],
    ['queue', 'left', 'b', 'direct', 'id'],
  ]) {
    const second = { answer: 1, decision: 'redo' }
    const first = { answer: 0, decision: 'keep' }
    const steps = [
      { scan }, { scan }, 'restart',
      { answer: 1, decision: 'bad' },
      { ...first, wrong: route }, { ...second, wrong: mismatch },
      second, 'restart', { ...second }, first,
      'answers', 'restart', { scan }, { ...first },
    ]
    const job = { alias, target, steps }
    verify(job, await run(structuredClone(job)))
  }
}
