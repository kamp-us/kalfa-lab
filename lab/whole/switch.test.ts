import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { Effect, Schema } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { Unavailable } from "../../examples/desk/Undo.ts"
import { Notes, NotesLive, Target } from "../../examples/notes/whole/Notes.ts"
import { editor } from "../../examples/notes/whole/editor.ts"
import { CanRead, Load } from "../../examples/notes/whole/Theme.ts"
import { type Call, checkLog, event } from "./journal.ts"

const text = "Check cart.ts"
const a = { id: 7, text }, b = { id: 8, text }
const target = { edit: 41 }
const pending = Schema.Struct({
  note: Schema.Int,
  pending: Schema.TaggedStruct("OutcomeUnknown", { notebook: Schema.NonEmptyString, id: Schema.NonEmptyString }),
})
const seed: Call[] = [
  ["a", "save", { text }, a, event("saved", a)], ["b", "save", { text }, b, event("saved", b)],
  ["007", "archive", { id: 7 }, target, event("archived", { id: 7 })],
]

// Use the lost-acknowledgement child without giving the editor its trace or target.
function prepare(dir: string) {
  mkdirSync(dir)
  const child = spawnSync(process.execPath, [join(import.meta.dirname, "lost.ts"), "lose", "after", "7"], {
    cwd: dir, encoding: "utf8", timeout: 10000,
  })
  assert.ifError(child.error)
  assert.equal(child.status, 0, child.stderr)
  const request = Schema.decodeUnknownSync(pending)(JSON.parse(readFileSync(join(dir, "pending"), "utf8")))
  const log = fileJournal(join(dir, "book"), { fenced: true })
  const records = Effect.promise(async () => {
    const read = await log.read('["Notes","log"]', 0)
    assert.equal(read._tag, "read")
    return read.entries.map(e => e.record)
  })
  const calls: number[] = []
  const counted = Notes.implement(env => Effect.map(NotesLive(env), live => ({
    outputs: live.outputs,
    operations: {
      ...live.operations,
      undoArchive: Effect.fn(function* (input: typeof Target.Type) {
        calls.push(input.edit)
        return yield* live.operations.undoArchive(input)
      }),
    },
  })))
  return Effect.gen(function* () {
    const before = yield* records
    assert.equal(before.length, 19)
    assert.deepEqual(request, { note: 7, pending: {
      _tag: "OutcomeUnknown", id: "007", notebook: JSON.parse(before[0]!).record.state.notebook,
    } })
    const host = yield* open(Notes, counted, log).pipe(
      Effect.provideService(CanRead, () => false), Effect.provideService(Load, () => undefined),
    )
    const ready = yield* records
    assert.deepEqual(ready.slice(0, before.length), before)
    checkLog(ready, "dark", seed)
    const observe = Effect.gen(function* () {
      const active = yield* host.client().outputs.active
      return { active, calls: [...calls], journal: yield* records }
    })
    return { host, request, ready, observe }
  })
}

type Snapshot = Effect.Success<Effect.Success<ReturnType<typeof prepare>>["observe"]>
function check(snapshot: Snapshot, before: string[], clicks: number) {
  const { active, calls, journal } = snapshot
  assert.deepEqual(active, clicks ? [a, b] : [b])
  assert.deepEqual(calls, Array(clicks).fill(41))
  assert.deepEqual(journal.slice(0, before.length), before)
  const ids = journal.map(line => JSON.parse(line).record.msg)
    .filter(msg => msg?._tag === "call" && msg.operation === "undoArchive").map(msg => msg.id)
  assert.equal(ids.length, clicks)
  assert(ids.every(id => typeof id === "string" && id.length > 0))
  assert.equal(new Set([...seed.map(call => call[0]), ...ids]).size, seed.length + clicks)
  const plan = [...seed]
  if (clicks) plan.push([ids[0], "undoArchive", target, a, event("restored", a)])
  if (clicks === 2) plan.push([ids[1], "undoArchive", target, { _tag: "Unavailable" }, "declined"])
  checkLog(journal, "dark", plan)
}

for (const first of ["A", "B"] as const) {
  test(`hold ${first}'s Undo and select the other notebook before clicking`, async t => {
    const root = mkdtempSync(join(tmpdir(), "switch-"))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const A = yield* prepare(join(root, "A"))
      const B = yield* prepare(join(root, "B"))
      assert.notEqual(A.request.pending.notebook, B.request.pending.notebook)
      const desk = editor(A.host)
      const left = yield* desk.recoverUndo(A.request.pending, A.request.note)
      desk.select(B.host)
      const right = yield* desk.recoverUndo(B.request.pending, B.request.note)
      const [origin, other, held, next] = first === "A" ? [A, B, left, right] : [B, A, right, left]
      check(yield* origin.observe, origin.ready, 0)
      check(yield* other.observe, other.ready, 0)
      desk.select(other.host)
      const reply = yield* held.run
      const one = yield* origin.observe, untouched = yield* other.observe
      const view = yield* desk.active
      const stale = yield* Effect.result(held.run)
      const repeated = yield* origin.observe, still = yield* other.observe
      desk.select(origin.host)
      const second = yield* next.run
      const final = yield* origin.observe, restored = yield* other.observe

      // Compare the intermediate views even if both replies and final lists agree.
      assert.deepEqual(reply, { restored: a, active: [a, b] })
      assert.deepEqual(second, reply)
      assert.deepEqual([final.active, restored.active], [[a, b], [a, b]])
      check(one, origin.ready, 1)
      check(untouched, other.ready, 0)
      assert.deepEqual(view, [b])
      assert.equal(stale._tag, "Failure")
      assert(stale.failure instanceof Unavailable)
      check(repeated, one.journal, 2)
      assert.deepEqual(still, untouched)
      assert.deepEqual(final, repeated)
      check(restored, still.journal, 1)
    })).pipe(Effect.timeout("10 seconds")))
  })
}
