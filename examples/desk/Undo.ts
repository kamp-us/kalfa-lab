import { Effect, Schema } from "effect"
import { Sequence, State } from "@kalfa/program"

export class Unavailable extends Schema.TaggedError<Unavailable>()("Unavailable", {}) {}

// One entry per reversible action, not a snapshot of the whole notebook.
export function make<Id extends number, A>(
  id: Schema.Codec<Id, unknown> & { make(n: number): Id },
  value: Schema.Codec<A, unknown>, first: number,
) {
  const Entry = Schema.Struct({ edit: id, value })
  return Effect.gen(function* () {
    const { ids, pending } = yield* State.Struct({
      ids: Sequence.make(first),
      pending: State.make(Schema.Array(Entry), []),
    })
    const record = <I, E, R>(run: (input: I) => Effect.Effect<A, E, R>) =>
      Effect.fn(function* (input: I) {
        const result = yield* run(input)
        const edit = id.make(yield* ids.next)
        yield* pending.update(entries => [...entries, { edit, value: result }])
        return { edit }
      })
    // Consumption is staged. If the enclosing operation fails, Program discards it too.
    const take = Effect.fn(function* ({ edit }: { edit: Id }) {
      const entry = (yield* pending.get).find(row => row.edit === edit)
      if (!entry) return yield* new Unavailable()
      yield* pending.update(entries => entries.filter(row => row.edit !== edit))
      return entry.value
    })
    return { record, take }
  })
}
