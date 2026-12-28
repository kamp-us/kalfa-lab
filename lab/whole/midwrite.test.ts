import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { Cause, Effect, Exit, Fiber, Schema, Scope } from "effect"
import { fileJournal } from "@kampus/tea/node"
import type { FencedJournal } from "@kampus/tea/persistence"
import { open, type Host } from "@kalfa/program/lab"
import { Notes, NotesLive, Target } from "../../examples/notes/whole/Notes.ts"
import { editor } from "../../examples/notes/whole/editor.ts"
import { CanRead, Load } from "../../examples/notes/whole/Theme.ts"
import { type Call, checkLog, event } from "./journal.ts"

const text = "Check cart.ts"
const a = { id: 7, text }, b = { id: 8, text }, target = { edit: 41 }
const plan: Call[] = [
  ["a", "save", { text }, a, event("saved", a)], ["b", "save", { text }, b, event("saved", b)],
  ["007", "archive", { id: 7 }, target, event("archived", { id: 7 })],
]
const Pending = Schema.Struct({
  note: Schema.Int,
  pending: Schema.TaggedStruct("OutcomeUnknown", { notebook: Schema.NonEmptyString, id: Schema.NonEmptyString }),
})

function seed(dir: string) {
  mkdirSync(dir)
  const child = spawnSync(process.execPath, [join(import.meta.dirname, "lost.ts"), "lose", "after", "7"], {
    cwd: dir, encoding: "utf8", timeout: 10000,
  })
  assert.ifError(child.error)
  assert.equal(child.status, 0, child.stderr)
  const request = Schema.decodeUnknownSync(Pending)(JSON.parse(readFileSync(join(dir, "pending"), "utf8")))
  const journal = () => fileJournal(join(dir, "book"), { fenced: true })
  // Fresh journal reader: don't ask a closed client for live outputs.
  const records = Effect.promise(async () => {
    const read = await journal().read('["Notes","log"]', 0)
    assert.equal(read._tag, "read")
    return read.entries.map(e => e.record)
  })
  return { request, journal, records }
}

const start = Effect.fn(function* (journal: FencedJournal) {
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
  const host = yield* open(Notes, counted, journal).pipe(
    Effect.provideService(CanRead, () => false), Effect.provideService(Load, () => undefined),
  )
  return { host, calls, active: host.client().outputs.active }
})

// Number of additional records while paused and just after shutdown. A complete
// Undo has five: request, application, answer, application and confirmation.
const cases = {
  live:               { paused: 0, stopped: 5, runsAgain: false },
  "request-rejected": { paused: 0, stopped: 0, runsAgain: false },
  "request-saved":    { paused: 1, stopped: 2, runsAgain: true },
  "answer-rejected":  { paused: 2, stopped: 2, runsAgain: true },
  "answer-saved":     { paused: 3, stopped: 5, runsAgain: false },
} as const
type Cut = keyof typeof cases

// Count attempts even when the host refuses them without appending a record.
function observe(host: Host<typeof Notes>) {
  const requests: { via: "client" | "recover", edit: number }[] = []
  const watch = (via: "client" | "recover", ops: ReturnType<typeof host.client>["operations"]): typeof ops => ({
    ...ops,
    undoArchive: input => Effect.suspend(() => {
      requests.push({ via, edit: input.edit })
      return ops.undoArchive(input)
    }),
  })
  const book: Host<typeof Notes> = {
    client(id) {
      const { outputs, operations } = host.client(id)
      return { outputs, operations: watch("client", operations) }
    },
    recover: pending => ({ operations: watch("recover", host.recover(pending).operations) }),
  }
  return { book, requests }
}
function pause(base: FencedJournal, cut: Cut) {
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
  const done = Promise.withResolvers<void>()
  const attempts: string[][] = [], receipts: string[] = []
  let holding = false
  const journal: FencedJournal = { ...base, async appendFenced(stream, rows, expected) {
    const match = cut.startsWith("request") ? "call" : "step_ok"
    if (cut === "live" || !rows.some(line => {
      const msg = JSON.parse(line).record.msg
      return msg?._tag === match && (msg.cmd ?? msg).operation === "undoArchive"
    })) return base.appendFenced(stream, rows, expected)
    attempts.push([...rows])
    const response = cut.endsWith("saved") ? await base.appendFenced(stream, rows, expected) :
      { _tag: "journal_io", operation: "append", uncertain: false, message: "not written" } as const
    receipts.push(response._tag)
    holding = true
    entered.resolve()
    await release.promise
    holding = false
    done.resolve()
    return response
  } }
  return { journal, entered, release, done, attempts, receipts, holding: () => holding }
}

function checkAttempt(cut: Cut, gate: ReturnType<typeof pause>, paused: string[], prefix: number) {
  const saved = cut.endsWith("saved")
  assert.deepEqual(gate.receipts, [saved ? "appended" : "journal_io"])
  assert.equal(gate.attempts.length, 1)
  const rows = gate.attempts[0]!
  assert.equal(rows.length, 1)
  const { record, seq } = JSON.parse(rows[0]!)
  assert.equal(record._tag, "message")
  if (saved) assert.equal(paused.at(-1), rows[0])
  if (cut.startsWith("request")) {
    assert.equal(seq, prefix + 1)
    const id = record.msg.id
    assert(typeof id === "string" && id.length && !plan.some(call => call[0] === id))
    assert.deepEqual(record.msg, { _tag: "call", id, operation: "undoArchive", input: target })
    assert.deepEqual(JSON.parse(record.id), ["caller", id])
  } else {
    assert.equal(seq, prefix + 3)
    const owed = JSON.parse(paused[prefix + 1]!).record.owed[0]
    assert.deepEqual(JSON.parse(record.id), ["answer", owed.id, 0])
    assert.deepEqual(record.msg.cmd, owed.effect)
    assert.equal(record.msg._tag, "step_ok")
    assert.deepEqual(record.msg.value.reply, a)
    assert.deepEqual(record.msg.value.events, event("restored", a))
  }
}

for (const cut of Object.keys(cases) as Cut[]) {
  test(`close during Undo: ${cut}`, async t => {
    const root = mkdtempSync(join(tmpdir(), "undo-write-"))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const A = seed(join(root, "A")), B = seed(join(root, "B"))
    const gate = pause(A.journal(), cut)
    t.after(() => gate.release.resolve())
    await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const session = yield* Scope.fork(yield* Effect.scope, "sequential")
      const old = yield* start(gate.journal).pipe(Scope.provide(session))
      const other = yield* start(B.journal())
      const before = yield* A.records, untouched = yield* B.records
      assert.deepEqual(yield* old.active, [b])
      assert.deepEqual(yield* other.active, [b])
      checkLog(before, "dark", plan)
      checkLog(untouched, "dark", plan)
      for (const [book, lines] of [[A, before], [B, untouched]] as const) {
        const notebook = JSON.parse(lines[0]!).record.state.notebook
        assert.deepEqual(book.request, { note: 7, pending: { _tag: "OutcomeUnknown", notebook, id: "007" } })
      }
      assert.notEqual(A.request.pending.notebook, B.request.pending.notebook)
      const origin = observe(old.host), selected = observe(other.host)
      const desk = editor(origin.book)
      const held = yield* desk.recoverUndo(A.request.pending, A.request.note)
      desk.select(selected.book)
      assert.deepEqual(origin.requests, [])
      const unchangedB = Effect.gen(function* () {
        assert.deepEqual([...selected.requests], [], "B must not receive even a refused Undo")
        assert.deepEqual(yield* B.records, untouched)
        assert.deepEqual([...other.calls], [])
        assert.deepEqual(yield* other.active, [b])
      })
      assert.deepEqual(yield* A.records, before)
      assert.deepEqual([...old.calls], [])
      yield* unchangedB
      const expected = cases[cut]
      const click = yield* Effect.forkChild(held.run)
      let paused = before
      if (cut !== "live") {
        yield* Effect.promise(() => gate.entered.promise)
        paused = yield* A.records
        const atPause = [...old.calls]
        // The last finalizer registered runs first. Do not release storage until
        // the session has actually started shutting down with the click pending.
        const atClose: boolean[] = []
        yield* Scope.addFinalizer(session, Effect.sync(() => {
          atClose.push(click.pollUnsafe() === undefined && gate.holding())
        }))
        assert.equal(click.pollUnsafe(), undefined)
        const closing = yield* Effect.forkChild(Scope.close(session, Exit.void), { startImmediately: true })
        // The caller can stop waiting while the notebook is still shutting down.
        // Keep storage held until we observe both notebooks at that instant.
        yield* Effect.gen(function* () {
          const reported = yield* Fiber.await(click)
          assert.deepEqual(atClose, [true], "click and storage must still be pending when shutdown begins")
          assert(gate.holding() && closing.pollUnsafe() === undefined)
          assert(Exit.isFailure(reported) && Cause.hasInterruptsOnly(reported.cause))
          assert.deepEqual(yield* A.records, paused)
          assert.deepEqual([...old.calls], atPause)
          yield* unchangedB
        }).pipe(Effect.timeout("3 seconds"), Effect.ensuring(Effect.sync(() => gate.release.resolve())))
        yield* Effect.promise(() => gate.done.promise)
        yield* Fiber.join(closing)
        assert.deepEqual(atPause, cut.startsWith("answer") ? [41] : [])
        assert.equal(paused.length, before.length + expected.paused)
        checkAttempt(cut, gate, paused, before.length)
      }
      const exit = yield* Fiber.await(click)
      if (cut === "live") yield* Scope.close(session, Exit.void)
      const stopped = yield* A.records
      assert.deepEqual(origin.requests, [{ via: "client", edit: 41 }])
      assert.deepEqual([...old.calls], expected.stopped ? [41] : [])
      assert.deepEqual(paused.slice(0, before.length), before)
      assert.deepEqual(stopped.slice(0, paused.length), paused)
      assert.equal(stopped.length, before.length + expected.stopped)
      yield* unchangedB
      if (cut === "live") {
        assert(Exit.isSuccess(exit))
        assert.deepEqual(exit.value, { restored: a, active: [a, b] })
      } else {
        assert(Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause), "expected an interrupted click")
      }

      if (expected.stopped) {
        const [request, applied] = stopped.slice(before.length).map(line => JSON.parse(line).record)
        assert.equal(request._tag, "message")
        assert.equal(request.msg._tag, "call")
        assert.equal(applied._tag, "applied")
        assert.equal(applied.sourceId, request.id)
        assert.deepEqual(JSON.parse(request.id), ["caller", request.msg.id])
      }
      const reopened = yield* start(A.journal())
      const ready = yield* A.records
      assert.deepEqual(ready.slice(0, stopped.length), stopped)
      const final = [...plan]
      if (expected.stopped) {
        const id = JSON.parse(stopped[before.length]!).record.msg.id
        assert(typeof id === "string" && id.length && !plan.some(call => call[0] === id))
        final.push([id, "undoArchive", target, a, event("restored", a)])
      }
      checkLog(ready, "dark", final)
      assert.deepEqual(reopened.calls, expected.runsAgain ? [41] : [])
      assert.deepEqual(yield* reopened.active, expected.stopped ? [a, b] : [b])
      yield* unchangedB
      assert.deepEqual(yield* A.records, ready)
    })).pipe(Effect.ensuring(Effect.sync(() => gate.release.resolve())), Effect.timeout("10 seconds")))
  })
}
