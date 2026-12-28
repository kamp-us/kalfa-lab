import { Program } from "@kalfa/program"
import { Effect, Schema } from "effect"

// A test of the existing API. The declaration alone doesn't tell a script about this reader.
export const Rows = Schema.Array(Schema.Struct({ id: Schema.Int, text: Schema.String }))
export class Unavailable extends Schema.TaggedError<Unavailable>()("Unavailable", {}) {}
export type Reader = Effect.Effect<typeof Rows.Type, Unavailable>

const Scan = Schema.Struct({ path: Schema.String, change: Schema.String })
const Report = Schema.Struct({ ...Scan.fields, ids: Schema.Array(Schema.Int) })
export const Brief = Program.make("Brief", {
  args: {},
  operations: { review: { input: Scan, success: Report, error: Unavailable } },
  outputs: {},
  events: { reported: Report },
})

export const using = (active: Reader) => Brief.implement(({ emit }) => Effect.succeed({
  operations: {
    review: Effect.fn(function* ({ path, change }: typeof Scan.Type) {
      const notes = yield* active
      const ids = notes.filter(note => note.text.includes(path)).map(note => note.id)
      const report = { path, change, ids }
      yield* emit("reported", report)
      return report
    }),
  },
  outputs: {},
}))
