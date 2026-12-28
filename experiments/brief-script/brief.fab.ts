// Current product API, not a proposed change to the four-map Lab declaration.
import { Program } from "@kalfa/program"
import { Context, Effect, Schema } from "effect"
export const rows = Schema.Array(Schema.Struct({ id: Schema.Int, text: Schema.String }))
export const active = {
  role: "book",
  path: [],
  operation: "active",
  version: "1",
  input: Schema.Struct({}),
  answer: rows,
  events: {},
} as const
class Book extends Context.Service<Book, Program.Provider<typeof active>>()("trial/Book") {}
export const need = { service: Book, contract: active }
const scan = Schema.Struct({ path: Schema.String, change: Schema.String })
export const declaration = Program.make("brief", {
  args: {},
  inputs: { review: scan.annotate({ actions: [] }) },
  outputs: {},
  startup: { actions: [] },
  events: { reported: Schema.Struct({ ...scan.fields, ids: Schema.Array(Schema.Int) }) },
  needs: [need] as const,
})
export const implementation = Program.implement(declaration, {
  inputs: {
    review: ({ path, change }) =>
      Effect.gen(function* () {
        const notes = yield* (yield* Book).call({})
        const ids = notes.filter(n => n.text.includes(path)).map(n => n.id)
        yield* Program.emit(declaration, "reported", { path, change, ids })
      }),
  },
})
