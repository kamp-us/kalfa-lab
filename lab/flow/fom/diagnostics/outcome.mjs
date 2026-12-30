import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { fileJournal } from '@kampus/tea/node'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { start, NeedsDecision } from '../overnight.ts'
import { Effect } from 'effect'

// These two scripts flag the same Feedback instance that received the comment.
// A different instance can produce identical callbacks and public events.
async function feedbackCalls(directory) {
  const notebooks = []
  const root = join(directory, 'instances')
  for (const name of await readdir(root)) {
    const journal = fileJournal(join(root, name), { fenced: true })
    const log = await journal.read(JSON.stringify(['Feedback', 'log']), 0)
    assert.equal(log._tag, 'read')
    const calls = log.entries.flatMap(({ record }) => {
      const { msg } = JSON.parse(record).record
      return msg?._tag === 'call' ? [[msg.operation, msg.input]] : []
    })
    if (calls.length) notebooks.push(calls)
  }
  return notebooks
}

export async function verify(text) {
  const cases = [
    { id: 'c17', reason: 'Choose a migration strategy' },
    { id: 'c42', patch: 'Replace the stale label' },
    { id: 'c81', reason: 'Confirm the retention period' },
  ]
  const review = { verdict: 'verified', evidence: 'Label matches the specification' }
  const calls = [], expected = [], flagged = [], findings = [], feedback = []
  const services = {
    prepare(comment) {
      calls.push(['prepare', structuredClone(comment)])
      const item = cases.find(({ id }) => id === comment.id)
      assert.ok(item, 'Unexpected comment')
      return item.reason
        ? Effect.fail(new NeedsDecision({ reason: item.reason }))
        : Effect.succeed(item.patch)
    },
    inspect(proposal) {
      calls.push(['inspect', structuredClone(proposal)])
      return Effect.succeed({ ...review })
    },
    received(flag) { calls.push(['received', structuredClone(flag)]) },
    mapped() {},
    observe() {},
  }

  const directory = await mkdtemp(join(tmpdir(), 'overnight-'))
  try {
    for (const { id, reason, patch } of cases) {
      const comment = { id, url: `https://example.org/comments/${id}`, revision: `rev-${id}`, body: `Review request ${id}` }
      expected.push(['prepare', comment])
      feedback.push(['receive', comment])
      if (reason) {
        const flag = { commentId: id, reason }
        expected.push(['received', flag])
        flagged.push(flag)
        feedback.push(['flag', flag])
      } else {
        expected.push(['inspect', { comment, patch }])
        findings.push({ comment, ...review })
      }
      for (const input of [{ ...comment }, undefined, undefined]) {
        const result = await start(directory, input, services, text)
        assert.deepEqual(calls, expected)
        assert.deepEqual(result.flagged, flagged)
        assert.deepEqual(result.findings, findings)
        assert.deepEqual(await feedbackCalls(directory), [feedback], 'wrong Feedback notebook')
      }
    }
    return calls
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
