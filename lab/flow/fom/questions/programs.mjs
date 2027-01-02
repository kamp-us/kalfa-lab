import { Effect, Schema as S } from 'effect'
import { Program, State } from '@kalfa/program'
import { Watch } from '../composition/plan.mjs'
import { rejectQuestion } from '../script.ts'

const scan = Watch.events.scanned
const answer = S.Struct({ change: S.NonEmptyString, decision: S.Literals(['keep', 'redo']) })
export class NotOutstanding extends S.TaggedError()('NotOutstanding', { change: S.NonEmptyString }) {}

export const Reviewer = Program.make('Reviewer', {
  args: {}, outputs: {}, events: { asks: scan },
  operations: {
    review: { input: scan, success: S.Boolean, error: S.Never },
    answer: { input: answer, success: answer, error: NotOutstanding },
  },
})

// Correlation is part of this reviewer's contract, not a shell convention
// that every question and answer share a field named 'change'.
export function matchesReview({when:[source,event],call:{target:[recipient,operation]},offset}, catalog, file) {
  if (source !== recipient || catalog[source] !== Reviewer || event !== 'asks' || operation !== 'answer') {
    rejectQuestion(file,offset,'Ask and answer on the same Reviewer in this room.',
      'Listen to the asks event of the Reviewer whose answer operation is exposed.')
  }
  return (edit,choice) => edit.change === choice.change
}

export const liveReviewer = Reviewer.implement(Effect.fn(function* ({ emit }) {
  const { outstanding, decisions } = yield* State.Struct({
    outstanding: State.make(S.Array(scan), []),
    decisions: State.make(S.Array(answer), []),
  })
  return { outputs: {}, operations: {
    review: Effect.fn(function* (edit) {
      yield* outstanding.update(all => [...all, edit])
      yield* emit('asks', edit)
      return true
    }),
    answer: Effect.fn(function* (choice) {
      const pending = yield* outstanding.get
      const { change } = choice
      const index = pending.findIndex(edit => edit.change === change)
      if (index < 0) return yield* new NotOutstanding({ change })
      yield* outstanding.set(pending.toSpliced(index, 1))
      yield* decisions.update(all => [...all, choice])
      return choice
    }),
  } }
}))
