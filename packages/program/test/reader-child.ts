import assert from "node:assert/strict"
import { appendFileSync, readFileSync, renameSync } from "node:fs"
import { join } from "node:path"
import { Effect } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { CanRead, Import, Load, Notes, ReadDenied } from "./Reader.ts"

const [, , dir, phase] = process.argv
assert(dir && phase)
const trace = (event: unknown) => appendFileSync(join(dir, "trace"), JSON.stringify(event) + "\n")
const journal = fileJournal(join(dir, "book"), { fenced: true })
let allowed = phase === "withdraw" || phase === "stage" || phase === "answer"
let calls = 0
const start = open(Notes, Import, {
  ...journal,
  appendFenced: async (key, rows, expected) => {
    const result = await journal.appendFenced(key, rows, expected)
    if (phase === "answer" && result._tag === "appended" &&
      rows.some(row => JSON.parse(row).record.msg?._tag === "init_ok")) process.exit(18)
    return result
  },
}).pipe(
  Effect.provideService(CanRead, path => {
    // The first initializer must finish before the second reaches this call.
    if (++calls === 2 && phase === "stage") process.exit(17)
    trace(["check", path, allowed])
    return allowed
  }),
  Effect.provideService(Load, path => {
    trace(["attempt", path])
    const lines = readFileSync(join(dir, path), "utf8").split("\n")
    trace(["read", path, lines])
    if (phase === "withdraw") allowed = false
    if (phase === "answer" && calls === 1) renameSync(join(dir, "next.md"), join(dir, path))
    return lines
  }),
)

await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  if (phase === "deny" || phase === "withdraw") {
    const error = yield* Effect.flip(start)
    assert(error instanceof ReadDenied)
    assert.equal(error.path, "notes.md")
    return
  }
  const host = yield* start
  assert.equal(phase, "open", "missed the intended interruption")
  const log = yield* Effect.promise(() => journal.read('["Notes","log"]', 0))
  assert.equal(log._tag, "read")
  const rows = log.entries.map(e => JSON.parse(e.record).record)
  const init = rows[0].owed[0].id
  assert(Number.isSafeInteger(init))
  assert.deepEqual(rows.filter(r => r._tag === "applied").map(r => r.sourceId), [JSON.stringify(["answer", init, 0])])
  assert.deepEqual(rows.filter(r => r._tag === "confirmed").map(r => r.event.id), [init])
  const { outputs } = host.client()
  console.log(JSON.stringify({ title: yield* outputs.title, lines: yield* outputs.lines }))
})).pipe(Effect.timeout("5 seconds")))
