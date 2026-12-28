import { Program, Sequence, State } from "@kalfa/program"
import { Effect, Schema } from "effect"

const Note = Schema.Struct({ id: Schema.Int, text: Schema.String })
const Notes = Schema.Array(Note)
const Save = Schema.Struct({ fail: Schema.Boolean })
export class CannotClear extends Schema.TaggedError<CannotClear>()("CannotClear", {}) {}

export const Book = Program.make("Book", {
  args: {},
  operations: { saveDraft: { input: Save, success: Note, error: CannotClear } },
  outputs: { attempts: Schema.Int, draft: Schema.String, notes: Notes },
  events: { saved: Note, tried: Schema.Int },
})

export const cases = ["nested", "flat", "bare", "late", "caught", "ok"] as const
type Case = typeof cases[number]

export const using = (mode: Case, announce: boolean, entered: (fail: boolean) => void) =>
  Book.implement(Effect.fn(function* ({ emit }) {
    const { ids, attempts, draft, notes } = yield* State.Struct({
      ids: Sequence.make(7), attempts: State.make(Schema.Int, 0),
      draft: State.make(Schema.String, "check cart.ts"), notes: State.make(Notes, []),
    })
    const save = Effect.fn(function* (text: string) {
      const note = { id: yield* ids.next, text }
      yield* notes.update(all => [...all, note])
      yield* emit("saved", note)
      return note
    })
    const clear = Effect.fn(function* (fail: boolean) {
      yield* draft.set("")
      if (fail) return yield* new CannotClear()
    })
    const saveDraft = Effect.fn(function* ({ fail }: typeof Save.Type) {
      entered(fail)
      yield* attempts.update(n => n + 1)
      if (announce) yield* emit("tried", yield* attempts.get)

      const edit = Effect.gen(function* () {
        const saving = save(yield* draft.get)
        const note = yield* (mode === "flat" ? saving : Effect.tx(saving))
        if (mode === "caught") {
          yield* Effect.tx(clear(fail)).pipe(Effect.catchTag("CannotClear", () => Effect.void))
        } else {
          yield* clear(fail && mode !== "late")
        }
        return note
      })
      const note = yield* (mode === "bare" ? edit : Effect.tx(edit))
      if (fail && mode === "late") return yield* new CannotClear()
      return note
    })
    return { operations: { saveDraft }, outputs: { attempts: attempts.get, draft: draft.get, notes: notes.get } }
  }))
