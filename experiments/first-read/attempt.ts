import assert from "node:assert/strict"
import { appendFileSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { Effect } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { Markdown, Rules, ImportNotes } from "./Import.ts"
import { Notes } from "./Notes.ts"

const [, , dir, phase] = process.argv
assert(dir && phase)
const journal = fileJournal(dir, { fenced: true })
const start = open(Notes, ImportNotes, {
  ...journal,
  appendFenced: async (key, rows, expected) => {
    const result = await journal.appendFenced(key, rows, expected)
    if (result._tag === "appended" && rows.some(row => JSON.parse(row).record.msg?._tag === phase)) {
      process.exit(17) // After storage, before the host gets its acknowledgement.
    }
    return result
  },
})

await Effect.runPromise(Effect.gen(function* () {
  if (phase === "deny") {
    assert.deepEqual(yield* Effect.flip(start), { _tag: "PolicyRejected" })
    return
  }
  const client = (yield* start).client()
  assert(phase === "save" || phase === "inspect", `Missed stop: ${phase}`)
  const before = yield* client.outputs.active
  if (phase === "inspect") return console.log(JSON.stringify(before))
  const saved = yield* client.operations.save({ text: "milk" })
  console.log(JSON.stringify({ before, saved, after: yield* client.outputs.active }))
}).pipe(
  Effect.provideService(Markdown, path => {
    const lines = readFileSync(join(dir, path), "utf8").split("\n")
    appendFileSync(join(dir, "reads"), JSON.stringify({ path, lines }) + "\n")
    if (phase === "read" && path === "notes.md") process.exit(17)
    return lines
  }),
  Effect.provideService(Rules, lines => lines[0] === "allow"),
  Effect.scoped, Effect.timeout("5 seconds"),
))
