import { Program, State } from '@kalfa/program'
import { Effect, Schema } from 'effect'
import type { Route } from './flow.ts'

// Each revision is pinned. A comment about a different commit needs another run.
const Comment = Schema.Struct({
  id: Schema.NonEmptyString, url: Schema.NonEmptyString,
  revision: Schema.NonEmptyString, body: Schema.NonEmptyString,
})
export type Comment = typeof Comment.Type
export class NeedsDecision extends Schema.TaggedError<NeedsDecision>()('NeedsDecision', {
  comment: Comment, reason: Schema.NonEmptyString,
}) {}
const Proposal = Schema.Struct({ comment: Comment, patch: Schema.NonEmptyString })
export type Proposal = typeof Proposal.Type
const Finding = Schema.Struct({
  comment: Comment, verdict: Schema.Literals(['verified', 'blocked']), evidence: Schema.NonEmptyString,
})
export type Finding = typeof Finding.Type

export const Feedback = Program.make('Feedback', {
  args: {}, outputs: {}, events: { commented: Comment, flagged: NeedsDecision },
  operations: {
    receive: { input: Comment, success: Schema.Boolean, error: Schema.Never },
    flag: { input: NeedsDecision, success: Schema.Boolean, error: Schema.Never },
  },
})
export const feedback = Feedback.implement(({ emit }) => Effect.succeed({
  outputs: {}, operations: {
    receive: comment => emit('commented', comment).pipe(Effect.as(true)),
    flag: problem => emit('flagged', problem).pipe(Effect.as(true)),
  },
}))

export const Repair = Program.make('Repair', {
  args: {}, outputs: {}, events: {},
  operations: { propose: { input: Comment, success: Proposal, error: NeedsDecision } },
})
export const repairing = (prepare: (comment: Comment) => Effect.Effect<string, NeedsDecision>) =>
  Repair.implement(() => Effect.succeed({
    outputs: {}, operations: {
      propose: comment => Effect.map(prepare(comment), patch => ({ comment, patch })),
    },
  }))

export const Checks = Program.make('Checks', {
  args: {}, events: {}, outputs: { findings: Schema.Array(Finding) },
  operations: { verify: { input: Proposal, success: Finding, error: Schema.Never } },
})
export const checking = (inspect: (proposal: Proposal) => Effect.Effect<Omit<Finding, 'comment'>>) =>
  Checks.implement(() => Effect.gen(function* () {
    const { findings } = yield* State.Struct({ findings: State.make(Checks.outputs.findings, []) })
    return {
      outputs: { findings: findings.get }, operations: {
        verify: Effect.fn(function* (proposal: Proposal) {
          const finding = { comment: proposal.comment, ...yield* inspect(proposal) }
          yield* findings.update(all => [...all, finding])
          return finding
        }),
      },
    }
  }))

export const catalog = { pr: Feedback, repair: Repair, checks: Checks }
export const overnight = {
  when: ['pr', 'commented'],
  call: ['repair', 'propose'],
  then: ['checks', 'verify'],
  onError: [NeedsDecision, 'pr', 'flag'],
} as const satisfies Route
