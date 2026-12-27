import { Effect, Schema } from "effect"
import { Sequence, State, type Read, type Write } from "@kalfa/program"

export const Outcome = Schema.Literals(["Changed", "Blocked", "Undone"])
export const choice = <S extends Schema.Top>(edit: S) => Schema.TaggedUnion({
  Empty: {},
  Blocked: { of: Schema.String, reason: Schema.String },
  Ready: { of: Schema.String, edit },
})

type Rules<A extends { readonly _tag: string }> = {
  first: number
  capture: (label: A["_tag"]) => Effect.Effect<A, never, Read>
  blocked: (change: A) => Effect.Effect<string | null, never, Read>
  restore: (change: A) => Effect.Effect<void, never, Read | Write>
}

// One slot, inside the author's operation. The host already owns rollback.
export function latest<Id extends number, A extends { readonly _tag: string }>(
  id: Schema.Codec<Id, unknown> & { make(n: number): Id },
  change: Schema.Codec<A, unknown>, rules: Rules<A>,
) {
  const Entry = Schema.Struct({ edit: id, change })
  return Effect.gen(function* () {
    const { ids, last } = yield* State.Struct({
      ids: Sequence.make(rules.first),
      last: State.make(Schema.NullOr(Entry), null),
    })
    const record = <I, B, E, R>(label: A["_tag"], run: (input: I) => Effect.Effect<B, E, R>) =>
      Effect.fn(function* (input: I) {
        const before = yield* rules.capture(label)
        const result = yield* run(input)
        yield* last.set({ edit: id.make(yield* ids.next), change: before })
        return result
      })
    const next = Effect.gen(function* () {
      const entry = yield* last.get
      if (!entry) return { _tag: "Empty" } as const
      const of = entry.change._tag
      const reason = yield* rules.blocked(entry.change)
      return reason === null
        ? { _tag: "Ready", of, edit: entry.edit } as const
        : { _tag: "Blocked", of, reason } as const
    })
    const undo = Effect.fn(function* ({ edit }: { edit: Id }) {
      const entry = yield* last.get
      if (!entry || entry.edit !== edit) return "Changed" as const
      if ((yield* rules.blocked(entry.change)) !== null) return "Blocked" as const
      yield* rules.restore(entry.change)
      yield* last.set(null)
      return "Undone" as const
    })
    return { record, next, undo }
  })
}
