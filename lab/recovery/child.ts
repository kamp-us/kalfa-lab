// One trusted Repair call per notebook. This fixture uses its comment ID as the call ID.
import assert from 'node:assert/strict'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { open } from '@kalfa/program/lab'
import { fileJournal } from '@kampus/tea/node'
import { Effect } from 'effect'
import { Repair, repairing, NeedsDecision, type Comment } from '../flow/overnight.ts'
import { recover, type Answer, type Use } from './recover.ts'

const [dir, mode, phase, cut, behavior] = process.argv.slice(2) as
  [string, Use['mode'], string, string, string]
const journal = fileJournal(join(dir, 'repair'), { fenced: true })
const file = (name: string) => join(dir, name)
const log = (name: string, value: unknown) => appendFileSync(file(name), JSON.stringify(value) + '\n')
const stop = (name: string) => {
  log('points', [phase, name])
  if (cut === name) process.exit(21)
}

// An independent simulated service. Each line in jobs represents one accepted job,
// its cost and its eventual result. A process can die before the service returns it.
function provider(input: Use['input'], key?: string): Answer {
  log('calls', { phase, input, key })
  const jobs = existsSync(file('jobs')) ? readFileSync(file('jobs'), 'utf8').trim().split('\n') : []
  if (key !== undefined && behavior !== 'ignore') {
    for (const line of jobs) {
      const job = JSON.parse(line)
      if (job.key === key) {
        assert.deepEqual(job.input, input)
        return job.answer
      }
    }
  }
  const answer: Answer = behavior === 'refuse'
    ? { kind: 'refused', reason: `scope ${phase}` }
    : { kind: 'patch', patch: `patch ${phase}` }
  log('jobs', { phase, input, key, answer, dollars: mode === 'repeatable' ? 0 : 20 })
  stop('accepted')
  return answer
}

async function notebook(): Promise<string> {
  const log = await journal.read(JSON.stringify(['Repair', 'log']), 0)
  assert.equal(log._tag, 'read')
  const birth = JSON.parse(log.entries[0]!.record).record
  assert.equal(birth._tag, 'birth')
  return birth.state.notebook
}

const prepare = Effect.fn(function* (comment: Comment) {
  log('entered', [phase, comment])
  const use = { notebook: yield* Effect.promise(notebook), request: comment.id, mode,
    input: { revision: comment.revision, body: comment.body } }
  const result = recover(file('tools'), use, provider, stop)
  switch (result.kind) {
    case 'unknown':
      // Stop the probe without returning an invented patch or a declared refusal.
      log('held', phase)
      process.exit(22)
    case 'conflict': throw new Error('Unexpected change to the saved call')
    case 'refused': return yield* new NeedsDecision({ comment, reason: result.reason })
    case 'patch': return result.patch
  }
})

await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const host = yield* open(Repair, repairing(prepare), journal)
  const comment = { id: '41', url: 'review', revision: 'A', body: 'compare all fields' }
  const id = comment.id
  const client = phase === 'first' ? host.client(id) : host.recover({
    _tag: 'OutcomeUnknown', notebook: yield* Effect.promise(notebook), id,
  })
  log('requests', [phase, phase === 'first' ? 'send' : 'lookup', id])
  const result = yield* Effect.result(client.operations.propose(comment))
  if (result._tag === 'Success') log('replies', { kind: 'success', value: result.success })
  else {
    assert.ok(result.failure instanceof NeedsDecision)
    log('replies', { kind: 'failure', reason: result.failure.reason, comment: result.failure.comment })
  }
})))
