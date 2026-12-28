// Run with the Lab's packed Program, in a different process from the product's Program.
import { appendFileSync } from "node:fs"
import { Effect } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { Notes, NotesLive } from "./examples/notes/whole/Notes.ts"
import { CanRead, Load } from "./examples/notes/whole/Theme.ts"

const [, , name, action] = process.argv
if (name !== "mine" && name !== "other") throw Error("Unknown book")
const observed = Notes.implement(env =>
  Effect.map(NotesLive(env), live => ({
    ...live,
    outputs: {
      ...live.outputs,
      active: Effect.suspend(() => {
        appendFileSync("reads", name + "\n")
        return live.outputs.active
      }),
    },
  })),
)
const result = await Effect.runPromise(
  Effect.scoped(
    Effect.gen(function* () {
      const log = fileJournal(name, { fenced: true })
      const book = (yield* open(Notes, observed, log)).client()
      if (action === "read") return yield* book.outputs.active
      if (action === "seed") {
        for (const text of ["check src/cart.ts", "only src/login.ts", "again: check src/cart.ts"])
          yield* book.operations.save({ text })
      } else if (action === "7" || action === "9") {
        yield* book.operations.archive({ id: Number(action) })
      } else throw Error("Unknown action")
      return null
    }),
  ).pipe(
    Effect.provideService(CanRead, () => true),
    Effect.provideService(Load, () => "dark"),
  ),
)
console.log(JSON.stringify(result))
