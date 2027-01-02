import assert from 'node:assert/strict'

function fresh(value, seen) {
  assert.equal(typeof value, 'string')
  assert.ok(value.length > 0)
  assert.ok(!seen.has(value), `duplicate ID: ${value}`)
  seen.add(value)
  return value
}

function byRequest(a, b) {
  return a.request < b.request ? -1 : a.request > b.request ? 1 : 0
}

function verify({ alias, final, steps }, frames) {
  assert.ok(Array.isArray(frames))
  assert.equal(frames.length, steps.length)
  const inner = new Set(), callers = new Set(), eventIds = new Set()
  const sends = [], answers = [], events = [], records = [], attempts = []
  const batches = []
  const success = { kind: 'success', value: true }

  for (const [i, step] of steps.entries()) {
    const frame = frames[i]
    let reply = null
    if (step === 'answers') {
      for (let j = answers.length; j < sends.length; j++) {
        const request = fresh(frame.reply[j]?.request, callers)
        answers.push({ actor: alias, operation: 'submit', request, input: sends[j].input, reply: success })
      }
      reply = answers
      batches.push([attempts.length, sends.length])
      attempts.push(...sends.map(send => ({ ...send, method: 'lookup' })).sort(byRequest))
    } else if (step !== 'restart') {
      if (final && sends.length) {
        const { message, column } = frame.reply
        assert.match(message, /ended/i)
        reply = { kind: 'error', message }
        if (Object.hasOwn(frame.reply, 'column')) {
          assert.equal(typeof column, 'number')
          reply.column = column
        }
      } else {
        const { id, revision } = step
        const input = { id, revision, body: 'Fix ' + id, url: 'local/' + id }
        const request = fresh(frame.attempts[attempts.length]?.request, inner)
        const send = { method: 'send', request, input }
        sends.push(send)
        attempts.push(send)
        events.push({ id: fresh(frame.events[events.length]?.id, eventIds),
          data: { commentId: id, evidence: 'sample check' } })
        records.push({ commentId: id, reason: 'sample check' })
        reply = success
      }
    }

    // Only lookups belonging to the same inspection can trade places.
    assert.ok(Array.isArray(frame.attempts))
    const observed = frame.attempts.slice()
    for (const [start, count] of batches) {
      observed.splice(start, count, ...observed.slice(start, start + count).sort(byRequest))
    }
    assert.deepEqual({ ...frame, attempts: observed }, { reply, attempts, events, records }, `step ${i + 1}`)
  }
}

export async function check(run) {
  const a = { id: '41', revision: 'abc' }
  const b = { id: '72', revision: 'r9' }
  const c = { id: 'X3', revision: 'd21' }
  const early = [a, 'answers', 'restart', 'answers', a, b, 'answers', 'restart', c, 'answers']
  const late = [b, 'answers', c, b, 'answers', 'restart', 'answers', a, b, 'answers']
  for (const job of [
    { alias: 'desk', child: 'night', event: 'reviewed', final: true, steps: early },
    { alias: 'desk', child: 'day', event: 'finished', final: false, steps: late },
    { alias: 'queue', child: 'night', event: 'finished', final: true, steps: late },
    { alias: 'queue', child: 'night', event: 'reviewed', final: false, steps: early },
  ]) {
    verify(job, await run({ ...job, steps: job.steps.map(s => typeof s === 'string' ? s : { ...s }) }))
  }
}
