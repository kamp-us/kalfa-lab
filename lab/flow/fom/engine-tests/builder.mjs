import assert from 'node:assert/strict'

const overnight = `from . use feedback, repair, checks

feedback as pr
repair as repair
checks as verifier

on @pr#commented (
  $comment -> @repair:propose
           -> @verifier:verify

  on NeedsDecision (
    -> { commentId: $comment.id, reason: .reason }
    -> @pr:flag
  )
)
`

const renamed = `from . use repair, checks, feedback

checks as review
feedback as inbox
repair as mend

on @inbox#commented (
  $note -> @mend:propose
        -> @review:verify

  on NeedsDecision (
    -> { commentId: $note.id, reason: .reason }
    -> @inbox:flag
  )
)
`

function event(id, revision, decision, lose = false) {
  const comment = { id, revision, body: `Discuss ${id}`, url: `https://example.org/comments/${id}` }
  return { op: 'comment', comment, decision, ...(lose ? { lose } : {}) }
}

async function trial(run, source, starts, { feedback, repair, checks }, field, steps) {
  const snapshots = await run(structuredClone({ source, steps }))
  assert.ok(Array.isArray(snapshots))
  assert.equal(snapshots.length, steps.length)
  const opened = [...starts], calls = [], verified = [], flags = [], statuses = []
  const ids = new Set()
  let pending

  for (const [index, step] of steps.entries()) {
    const seen = snapshots[index]
    const where = `${feedback}/${field} step ${index + 1} (${step.op})`
    function send(alias, operation, input) {
      // Only the fresh ID comes from the observation. Keep it fixed for every later prefix.
      const id = seen.calls[calls.length]?.id
      assert.ok(typeof id === 'string' && id.length > 0 && !ids.has(id), `${where}: fresh ${operation} ID`)
      ids.add(id)
      const request = { method: 'send', alias, operation, id, input }
      calls.push(request)
      return request
    }

    if (step.op === 'reopen') {
      opened.push(...starts)
      if (pending) {
        calls.push({ ...pending, method: 'lookup' })
        statuses[statuses.length - 1] = 'done'
        pending = undefined
      }
    } else {
      const { comment, decision, lose } = step
      send(repair, 'propose', comment)
      if ('patch' in decision) {
        const proposal = { comment, patch: decision.patch }
        send(checks, 'verify', proposal)
        verified.push(proposal)
      } else {
        const flag = { commentId: comment[field], reason: decision.reason }
        const request = send(feedback, 'flag', flag)
        flags.push(flag)
        if (lose) pending = request
      }
      statuses.push(lose ? 'pending' : 'done')
    }

    assert.deepEqual(seen.starts, opened, `${where}: starts`)
    assert.deepEqual(seen.calls, calls, `${where}: attempts`)
    assert.deepEqual(seen.verified, verified, `${where}: verification inputs`)
    assert.deepEqual(seen.flags, flags, `${where}: committed flags`)
    assert.deepEqual(seen.statuses, statuses, `${where}: completion`)
  }
}

export async function check(run) {
  const original = { feedback: 'pr', repair: 'repair', checks: 'verifier' }
  const other = { feedback: 'inbox', repair: 'mend', checks: 'review' }
  const reopen = { op: 'reopen' }
  const cold = [
    event('one', 'r1', { reason: 'Needs design' }, true), reopen, reopen,
    event('two', 'r1', { patch: 'Add guard' }),
    event('three', 'r2', { reason: 'Missing context' }), reopen,
  ]
  const hot = [
    event('four', 'r3', { patch: 'Fix parser' }),
    event('five', 'r4', { reason: 'Needs owner' }),
    event('six', 'r4', { reason: 'Needs owner' }, true), reopen, reopen,
    event('seven', 'r5', { patch: 'Fix renderer' }),
  ]
  const twice = [
    reopen,
    event('eight', 'r6', { reason: 'Check scope' }, true), reopen,
    event('nine', 'r6', { reason: 'Check scope' }, true), reopen, reopen,
  ]
  const normalOrder = ['pr', 'repair', 'verifier']
  const changedOrder = ['review', 'inbox', 'mend']
  await trial(run, overnight, normalOrder, original, 'id', cold)
  await trial(run, overnight.replace('$comment.id', '$comment.revision'), normalOrder, original, 'revision', hot)
  await trial(run, renamed, changedOrder, other, 'id', hot)
  await trial(run, renamed.replace('$note.id', '$note.revision'), changedOrder, other, 'revision', twice)
}
