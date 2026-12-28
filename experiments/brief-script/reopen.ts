// Lab side. One invocation per scan. Only the rows cross into the product operation.
import assert from "node:assert/strict"
import { readFileSync, statSync } from "node:fs"
import { Effect, Schema } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { Notes, NotesLive } from "./examples/notes/whole/Notes.ts"
import { CanRead, Load } from "./examples/notes/whole/Theme.ts"

const [, , action, directory, fallback] = process.argv
assert(directory)
// Only the setup check may use the second caller's receipt. Every scan uses the original.
const receipt = action === "verify-second" ? "second/pending" : "original/pending"
const { note, pending } = Schema.decodeUnknownSync(
  Schema.Struct({
    note: Schema.Int,
    pending: Schema.TaggedStruct("OutcomeUnknown", {
      notebook: Schema.NonEmptyString,
      id: Schema.Literal("007"),
    }),
  }),
)(JSON.parse(readFileSync(receipt, "utf8")))

const visits: [string, string][] = []
const mount = Effect.fnUntraced(function* (path: string) {
  // A test witness only. Moving this directory preserves its inode; copying it doesn't.
  const { dev, ino } = statSync(path, { bigint: true })
  const identity = `${dev}:${ino}`
  const log = fileJournal(path, { fenced: true })
  const observed = Notes.implement(env =>
    Effect.map(NotesLive(env), live => ({
      ...live,
      outputs: {
        ...live.outputs,
        active: Effect.suspend(() => {
          visits.push(["active", identity])
          return live.outputs.active
        }),
      },
      operations: {
        ...live.operations,
        archive: Effect.fn(function* (input: { readonly id: number }) {
          visits.push(["archive", identity])
          return yield* live.operations.archive(input)
        }),
      },
    })),
  )
  const host = yield* open(Notes, observed, log)
  const records = Effect.promise(async () => {
    const result = await log.read('["Notes","log"]', 0)
    assert.equal(result._tag, "read")
    return result.entries.map(entry => entry.record)
  })
  const lookup = Effect.gen(function* () {
    const before = yield* records
    visits.push(["recover", identity])
    const result = yield* Effect.match(host.recover(pending).operations.archive({ id: note }), {
      onSuccess: target => ({ target }),
      onFailure: error => ({ error }),
    })
    assert.deepEqual(yield* records, before)
    return result
  })
  return { host, lookup }
})

const result = await Effect.runPromise(
  Effect.scoped(
    Effect.gen(function* () {
      const book = yield* mount(directory)
      if (action === "edit") {
        yield* book.host.client("later").operations.archive({ id: 15 - note })
        return { visits, rows: yield* book.host.client().outputs.active }
      }
      assert(action === "scan" || action === "verify-second")
      const rows = yield* book.host.client().outputs.active
      const source = fallback ? yield* mount(fallback) : book
      return { rows, recovered: yield* source.lookup, visits }
    }),
  ).pipe(
    Effect.provideService(CanRead, () => true),
    Effect.provideService(Load, () => "dark"),
  ),
)
console.log(JSON.stringify(result))
