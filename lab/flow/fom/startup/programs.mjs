import { Program, State } from '@kalfa/program'
import { Effect, Schema } from 'effect'
import { Native } from '../../host.ts'
import { Feedback as Direct } from '../../overnight.ts'
import { NeedsDecision } from '../overnight.ts'

const args = { repository: Schema.NonEmptyString }
const Comment = Direct.events.commented
const Commented = Schema.Struct({ ...args, ...Comment.fields })
const Flag = Schema.Struct({ commentId: Schema.NonEmptyString, reason: Schema.NonEmptyString })
const Feedback = Program.make('Feedback', {
  args, outputs: {}, events: { commented: Commented, flagged: Flag },
  operations: {
    receive: Direct.operations.receive,
    flag: { input: Flag, success: Schema.Boolean, error: Schema.Never },
  },
})

const Review = Schema.Struct({
  revision: Schema.NonEmptyString, problem: Schema.NonEmptyString,
  intent: Schema.NonEmptyString, scope: Schema.NonEmptyString,
})
const Proposal = Schema.Struct({ ...args, ...Review.fields, patch: Schema.NonEmptyString })
const Patcher = Program.make('Patcher', {
  args, outputs: {}, events: {},
  operations: { propose: { input: Review, success: Proposal, error: NeedsDecision } },
})

const Finding = Schema.Struct({
  proposal: Proposal, verdict: Schema.Literals(['verified', 'blocked']), evidence: Schema.NonEmptyString,
})
const Checks = Program.make('Checks', {
  args, outputs: { findings: Schema.Array(Finding) }, events: {},
  operations: { verify: { input: Proposal, success: Finding, error: Schema.Never } },
})

export function configured({ inspect, received }) {
  const feedback = Feedback.implement(({ args: { repository }, emit }) => Effect.succeed({
    outputs: {}, operations: {
      receive: comment => emit('commented', { repository, ...comment }).pipe(Effect.as(true)),
      flag: Effect.fn(function* (flag) {
        received(flag)
        yield* emit('flagged', flag)
        return true
      }),
    },
  }))
  // A local proposal only. The demo's prepare service decides by comment ID,
  // which isn't part of a configured review.
  const repair = Patcher.implement(({ args: { repository } }) => Effect.succeed({
    outputs: {}, operations: {
      propose: review => Effect.succeed({
        repository, ...review, patch: `Sample edit for ${repository}@${review.revision}: ${review.problem}`,
      }),
    },
  }))
  const checks = Checks.implement(({ args: { repository } }) => Effect.gen(function* () {
    const { findings } = yield* State.Struct({ findings: State.make(Checks.outputs.findings, []) })
    return {
      outputs: { findings: findings.get }, operations: {
        verify: Effect.fn(function* (proposal) {
          const result = proposal.repository === repository
            ? yield* inspect(proposal)
            : { verdict: 'blocked', evidence: `Expected repository ${repository}` }
          const finding = { proposal, ...result }
          yield* findings.update(all => [...all, finding])
          return finding
        }),
      },
    }
  }))
  return {
    feedback: new Native(Feedback, feedback), repair: new Native(Patcher, repair),
    checks: new Native(Checks, checks),
  }
}
