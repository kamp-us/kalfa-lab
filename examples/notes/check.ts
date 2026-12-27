import assert from "node:assert/strict"
import { Effect } from "effect"
import { clientOf, type Host } from "../../experiments/notes-save/fixtures/notes/client.ts"
import { Announce, Read, Write, emit, prepare } from "../../experiments/notes-save/fixtures/notes/fixture.ts"
import { Notes, NotesLive } from "./Notes.ts"
import { saveMilk } from "./caller.ts"
import { CommitFailed, Program } from "./lab.ts"

// Local validation choice, separate from the public four-map type check.
// TypeScript can forget a field when a value is passed through a narrower type.
const { args, operations, outputs, events } = Notes
const declaration = { args, operations, outputs, events }
const wider = { ...declaration, needs: [] }
const narrowed: typeof declaration = wider
assert.doesNotThrow(() => Program.make("AnotherNotebook", declaration))
assert.throws(() => Program.make("AnotherNotebook", narrowed), TypeError)

// The simulated host owns commit and event counts. The author cannot see them.
const exercise = Effect.fn(function* (mode: "original" | "copy" | "wrong-id") {
  const { handlers } = yield* prepare(NotesLive({ args: {}, emit }))
  let cells: Record<string, unknown> = {}
  let refuseCommit = false
  const commits: unknown[][] = []
  const host: Host<typeof CommitFailed.Type> = {
    read: (job) => Effect.suspend(() => Effect.provideService(job, Read, structuredClone(cells))),
    call: (job) => Effect.gen(function* () {
      const next = structuredClone(cells)
      const events: unknown[] = []
      const reply = yield* job.pipe(
        Effect.provideService(Read, next),
        Effect.provideService(Write, next),
        Effect.provideService(Announce, (name, data) => events.push([name, data])),
      )
      if (refuseCommit) return yield* Effect.fail(CommitFailed.make({}))
      cells = structuredClone(next)
      commits.push(structuredClone(events))
      return reply
    }),
  }
  const writer = clientOf(Notes, {
    ...handlers,
    operations: {
      save: (input) => Effect.map(handlers.operations.save(input), (note) => {
        if (mode === "wrong-id") return { ...note, id: 999 }
        return mode === "copy" ? { ...note } : note
      }),
    },
  }, host)
  const reader = clientOf({ operations: {}, outputs: Notes.outputs }, handlers, host)
  const active = reader.outputs.active
  const milk = { id: 7, text: "milk" }
  const again = { id: 8, text: "milk" }
  const first = yield* saveMilk(writer)
  assert.deepStrictEqual(yield* active, [milk])
  assert.deepStrictEqual(yield* Effect.flip(writer.operations.save({ text: "  " })), { _tag: "InvalidNote" })
  assert.deepStrictEqual(yield* active, [milk])
  assert.equal(commits.length, 1)
  refuseCommit = true
  assert.deepStrictEqual(yield* Effect.flip(saveMilk(writer)), { _tag: "CommitFailed" })
  assert.deepStrictEqual(yield* active, [milk])
  assert.equal(commits.length, 1)
  refuseCommit = false
  const second = yield* saveMilk(writer)
  assert.deepStrictEqual(yield* active, [milk, again])
  assert.deepStrictEqual(commits, [[["saved", milk]], [["saved", again]]])
  return [first, second]
})

const checkReplies = (ids: number[]) => assert.deepStrictEqual(ids, [7, 8])
for (const mode of ["original", "copy", "wrong-id"] as const) {
  const ids = await Effect.runPromise(exercise(mode))
  if (mode === "wrong-id") {
    assert.deepStrictEqual(ids, [999, 999])
    assert.throws(() => checkReplies(ids), assert.AssertionError)
  } else checkReplies(ids)
  console.log(mode, ids, mode === "wrong-id" ? "caught" : "passed")
}
