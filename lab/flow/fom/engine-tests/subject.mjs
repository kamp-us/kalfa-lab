import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Effect } from 'effect'
import { NeedsDecision, session } from '../overnight.ts'

export async function run({source, steps}) {
  const starts = [], calls = [], verified = [], flags = [], rows = []
  const decisions = new Map(), checkpoints = new Map()
  const lost = new Error('Flag committed without confirmation')
  let lose
  const services = {
    opened(alias) { starts.push(alias) },
    state(id, checkpoint) {
      checkpoints.set(id, checkpoint.kind === 'done' ? 'done' : 'pending')
    },
    prepare({id}) {
      const decision = decisions.get(id)
      return 'patch' in decision ? Effect.succeed(decision.patch)
        : Effect.fail(new NeedsDecision({reason:decision.reason}))
    },
    inspect(proposal) {
      verified.push(structuredClone(proposal))
      return Effect.succeed({verdict:'verified', evidence:'ok'})
    },
    received(flag) { flags.push(structuredClone(flag)) },
    mapped() {},
    observe(method, {target:[alias, operation], id, input}, result) {
      calls.push(structuredClone({method, alias, operation, id, input}))
      if (lose && method === 'send' && operation === 'flag' && result.kind === 'success') throw lost
    },
  }

  async function advance(send, step) {
    if (step.op === 'comment') decisions.set(step.comment.id, step.decision)
    lose = step.lose
    try {
      const reply = await send(step.op === 'comment' ? step.comment : undefined)
      assert.ok(!lose, 'Expected to lose the flag confirmation')
      assert.deepEqual(reply.flagged, flags)
      assert.deepEqual(reply.statuses, [...checkpoints.values()])
    } catch (error) {
      // No reply at the cut. The next successful drain checks the journal too.
      if (error !== lost) throw error
    }
    rows.push(structuredClone({starts, calls, verified, flags, statuses:[...checkpoints.values()]}))
  }

  const directory = mkdtempSync(join(tmpdir(), 'overnight-'))
  try {
    // An immediate reopen still closes an initial session with no comments.
    if (steps[0]?.op === 'reopen') await Effect.runPromise(Effect.scoped(session(directory, services, source)))
    let index = 0
    while (index < steps.length) {
      await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
        const send = yield* session(directory, services, source)
        do {
          const step = steps[index++]
          yield* Effect.promise(() => advance(send, step))
          if (step.lose) {
            assert.equal(steps[index]?.op, 'reopen')
            break
          }
        } while (index < steps.length && steps[index].op !== 'reopen')
      })))
    }
    return rows
  } finally { rmSync(directory, {recursive:true, force:true}) }
}
