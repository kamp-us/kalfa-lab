import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { Cause, Deferred, Effect, Exit, Fiber, Schema, Scope } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { Unavailable } from "../../examples/desk/Undo.ts"
import { Notes, NotesLive, Target } from "../../examples/notes/whole/Notes.ts"
import { editor } from "../../examples/notes/whole/editor.ts"
import { CanRead, Load } from "../../examples/notes/whole/Theme.ts"
import { type Call, checkLog, event } from "./journal.ts"

const text = "Check cart.ts"
const a = { id: 7, text }, b = { id: 8, text }
const pending = Schema.Struct({
  note: Schema.Int,
  pending: Schema.TaggedStruct("OutcomeUnknown", { notebook: Schema.NonEmptyString, id: Schema.NonEmptyString }),
})
const saves: Call[] = [
  ["a", "save", { text }, a, event("saved", a)], ["b", "save", { text }, b, event("saved", b)],
]
const archive = (key: string, id: number, edit: number): Call =>
  [key, "archive", { id }, { edit }, event("archived", { id })]

const watch = Effect.fn(function* (dir: string) {
  const log = fileJournal(join(dir, "book"), { fenced: true })
  const records = Effect.promise(async () => {
    const read = await log.read('["Notes","log"]', 0)
    assert.equal(read._tag, "read")
    return read.entries.map(e => e.record)
  })
  const archives: number[] = [], clicks: number[] = []
  const counted = Notes.implement(env => Effect.map(NotesLive(env), live => ({
    outputs: live.outputs,
    operations: {
      ...live.operations,
      archive: Effect.fn(function* (input: { readonly id: number }) {
        archives.push(input.id)
        return yield* live.operations.archive(input)
      }),
      undoArchive: Effect.fn(function* (input: typeof Target.Type) {
        clicks.push(input.edit)
        return yield* live.operations.undoArchive(input)
      }),
    },
  })))
  const before = yield* records
  const host = yield* open(Notes, counted, log).pipe(
    Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => "dark"),
  )
  const ready = yield* records
  assert.deepEqual(ready.slice(0, before.length), before)
  const notebook = JSON.parse(ready[0]!).record.state.notebook
  assert(typeof notebook === "string" && notebook.length)
  const observe = Effect.gen(function* () {
    const active = yield* host.client().outputs.active
    return { active, clicks: [...clicks], archives: [...archives], journal: yield* records }
  })
  const entries = () => ({ clicks: [...clicks], archives: [...archives] })
  return { host, notebook, before, ready, observe, entries }
})

// Use the lost-acknowledgement child without giving the editor its trace or target.
const prepare = Effect.fn(function* (dir: string, id: 7 | 8) {
  mkdirSync(dir)
  const child = spawnSync(process.execPath, [join(import.meta.dirname, "lost.ts"), "lose", "after", String(id)], {
    cwd: dir, encoding: "utf8", timeout: 10000,
  })
  assert.ifError(child.error)
  assert.equal(child.status, 0, child.stderr)
  const request = Schema.decodeUnknownSync(pending)(JSON.parse(readFileSync(join(dir, "pending"), "utf8")))
  const book = yield* watch(dir)
  assert.deepEqual(request, { note: id, pending: { _tag: "OutcomeUnknown", id: "007", notebook: book.notebook } })
  const plan = [...saves]
  const edit = id === 7 ? 41 : 42
  if (id === 8) plan.push(archive("prior", 7, 41), ["prior undo", "undoArchive", { edit: 41 }, a, event("restored", a)])
  assert.equal(book.before.length, 6 + plan.length * 5 + 3)
  plan.push(archive("007", id, edit))
  checkLog(book.ready, "dark", plan)
  return { ...book, request, plan, edit, archived: id === 7 ? a : b, visible: id === 7 ? b : a }
})

type Book = Effect.Success<ReturnType<typeof prepare>>
type Snapshot = Effect.Success<Book["observe"]>
function check(book: Book, snapshot: Snapshot, before: string[], clicks: 0 | 1 | 2) {
  const { active, journal } = snapshot
  assert.deepEqual(active, clicks ? [a, b] : [book.visible])
  assert.deepEqual(snapshot.clicks, Array(clicks).fill(book.edit))
  assert.deepEqual(snapshot.archives, [])
  assert.deepEqual(journal.slice(0, before.length), before)
  const ids = journal.slice(book.ready.length).map(line => JSON.parse(line).record.msg)
    .filter(msg => msg?._tag === "call" && msg.operation === "undoArchive").map(msg => msg.id)
  assert.equal(ids.length, clicks)
  assert(ids.every(id => typeof id === "string" && id.length > 0))
  assert.equal(new Set([...book.plan.map(call => call[0]), ...ids]).size, book.plan.length + clicks)
  const plan = [...book.plan], target = { edit: book.edit }
  if (clicks) plan.push([ids[0], "undoArchive", target, book.archived, event("restored", book.archived)])
  if (clicks === 2) plan.push([ids[1], "undoArchive", target, { _tag: "Unavailable" }, "declined"])
  checkLog(journal, "dark", plan)
}

for (const id of [7, 8] as const) for (const first of ["A", "B"] as const) {
  test(`A archived 7, B archived ${id}: hold ${first}'s Undo and select the other notebook`, async t => {
    const root = mkdtempSync(join(tmpdir(), "switch-"))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const A = yield* prepare(join(root, "A"), 7)
      const B = yield* prepare(join(root, "B"), id)
      assert.notEqual(A.notebook, B.notebook)
      const desk = editor(A.host)
      const left = yield* desk.recoverUndo(A.request.pending, A.request.note)
      desk.select(B.host)
      const right = yield* desk.recoverUndo(B.request.pending, B.request.note)
      const [origin, other, held, next] = first === "A" ? [A, B, left, right] : [B, A, right, left]
      check(origin, yield* origin.observe, origin.ready, 0)
      check(other, yield* other.observe, other.ready, 0)
      desk.select(other.host)
      assert.deepEqual(yield* desk.active, [other.visible])
      const reply = yield* held.run
      const one = yield* origin.observe, untouched = yield* other.observe
      const view = yield* desk.active
      const stale = yield* Effect.result(held.run)
      const repeated = yield* origin.observe, still = yield* other.observe
      desk.select(origin.host)
      const second = yield* Effect.result(next.run)
      const final = yield* origin.observe, restored = yield* other.observe

      // Keep both final views, even when an earlier click went to the wrong place.
      assert.deepEqual(reply, { restored: origin.archived, active: [a, b] })
      check(origin, one, origin.ready, 1)
      check(other, untouched, other.ready, 0)
      assert.deepEqual(view, [other.visible])
      assert.equal(stale._tag, "Failure")
      assert(stale.failure instanceof Unavailable)
      check(origin, repeated, one.journal, 2)
      assert.deepEqual(still, untouched)
      assert.equal(second._tag, "Success")
      assert.deepEqual(second.success, { restored: other.archived, active: [a, b] })
      assert.deepEqual(final, repeated)
      check(other, restored, still.journal, 1)
    })).pipe(Effect.timeout("10 seconds")))
  })
}

// Hold only delivery to the editor. The notebook has already answered.
const holdAnswer = Effect.fn(function* (book: Book) {
  const arrived = yield* Deferred.make<typeof Target.Type>()
  const release = yield* Deferred.make<void>()
  const requests: number[] = []
  const desk = editor({
    client() {
      const { outputs, operations } = book.host.client()
      return { outputs, operations: {
        ...operations,
        undoArchive: input => Effect.suspend(() => {
          requests.push(input.edit)
          return operations.undoArchive(input)
        }),
      } }
    },
    recover(pending) {
      const { operations } = book.host.recover(pending)
      return { operations: {
        ...operations,
        archive: input => operations.archive(input).pipe(Effect.tap(target => Effect.gen(function* () {
          yield* Deferred.succeed(arrived, target)
          yield* Deferred.await(release)
        }))),
      } }
    },
  })
  const waiting = yield* Effect.forkChild(desk.recoverUndo(book.request.pending, book.request.note))
  assert.deepEqual(yield* Deferred.await(arrived), { edit: book.edit })
  return { desk, waiting, release, requests }
})

const marker = { id: 9, text: "Only in B" }
const markerCall: Call = ["marker", "save", { text: marker.text }, marker, event("saved", marker)]
const mark = Effect.fn(function* (book: Book) {
  yield* book.host.client("marker").operations.save({ text: marker.text })
  const before = yield* book.observe
  checkLog(before.journal, "dark", [...book.plan, markerCall])
  assert.deepEqual(before.active, [b, marker])
  assert.deepEqual(before.clicks, [])
  assert.deepEqual(before.archives, [])
  return before
})

test("switch to B while A's recovered Archive answer is still on the way", async t => {
  const root = mkdtempSync(join(tmpdir(), "waiting-switch-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const A = yield* prepare(join(root, "A"), 7)
    const B = yield* prepare(join(root, "B"), 7)
    assert.notEqual(A.notebook, B.notebook)
    const before = yield* mark(B)

    const { desk, waiting, release } = yield* holdAnswer(A)
    desk.select(B.host)
    assert.deepEqual(yield* desk.active, [b, marker])
    assert.equal(waiting.pollUnsafe(), undefined)
    yield* Deferred.succeed(release, undefined)
    const held = yield* Fiber.join(waiting)
    check(A, yield* A.observe, A.ready, 0)
    assert.deepEqual(yield* B.observe, before)
    const reply = yield* held.run
    const afterA = yield* A.observe, afterB = yield* B.observe
    assert.deepEqual(afterB, before, "B received A's Undo while recovery was waiting")
    check(A, afterA, A.ready, 1)
    assert.deepEqual(reply, { restored: a, active: [a, b] })
    assert.deepEqual(yield* desk.active, [b, marker])
  })).pipe(Effect.timeout("10 seconds")))
})

for (const timing of ["before", "after"] as const) {
  test(`close A ${timing} delivering the recovered target, then reopen A with B selected`, async t => {
    const root = mkdtempSync(join(tmpdir(), "held-undo-"))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const dir = join(root, "A")
      const session = yield* Scope.fork(yield* Effect.scope, "sequential")
      const A = yield* prepare(dir, 7).pipe(Scope.provide(session))
      const B = yield* prepare(join(root, "B"), 7)
      assert.notEqual(A.notebook, B.notebook)
      const marked = yield* mark(B)
      const { desk, waiting, release, requests } = yield* holdAnswer(A)
      const deliver = Effect.gen(function* () {
        assert.equal(waiting.pollUnsafe(), undefined)
        yield* Deferred.succeed(release, undefined)
        return yield* Fiber.join(waiting)
      })
      const early = timing === "after" ? yield* deliver : undefined
      desk.select(B.host)
      check(A, yield* A.observe, A.ready, 0)
      assert.deepEqual(yield* desk.active, marked.active)
      assert.deepEqual(yield* B.observe, marked)
      assert.equal(yield* Deferred.isDone(release), timing === "after")
      assert.equal(waiting.pollUnsafe() === undefined, timing === "before")
      yield* Scope.close(session, Exit.void)
      const reopened = yield* watch(dir)
      assert.equal(reopened.notebook, A.notebook)
      assert.deepEqual(reopened.ready, A.ready)
      const held = early ?? (yield* deliver)
      assert.deepEqual(yield* desk.active, marked.active)
      check(A, yield* reopened.observe, A.ready, 0)
      assert.deepEqual(yield* B.observe, marked)
      assert.deepEqual([...requests], [], "Undo invoked before the old click")
      // A timeout of the observer must not count as interruption of the click.
      const old = yield* Effect.exit(held.run).pipe(Effect.timeout("2 seconds"))
      const afterA = yield* reopened.observe, afterB = yield* B.observe
      assert.deepEqual([...requests], [41], "old click must reach the original client")
      assert.deepEqual(A.entries(), { archives: [], clicks: [] })
      check(A, afterA, A.ready, 0)
      assert.deepEqual(afterB, marked)
      assert(Exit.isFailure(old), "expected the closed client's action to stop")
      assert(Cause.hasInterruptsOnly(old.cause), `expected interruption, got ${Cause.pretty(old.cause)}`)

      desk.select(reopened.host)
      const fresh = yield* desk.recoverUndo(A.request.pending, A.request.note)
      check(A, yield* reopened.observe, A.ready, 0)
      desk.select(B.host)
      assert.deepEqual(yield* fresh.run, { restored: a, active: [a, b] })
      const restored = yield* reopened.observe
      check(A, restored, A.ready, 1)
      assert.deepEqual(yield* B.observe, afterB)
      const other = yield* desk.recoverUndo(B.request.pending, B.request.note)
      assert.deepEqual(yield* B.observe, afterB)
      assert.deepEqual(yield* other.run, { restored: a, active: [a, b, marker] })
      const finalB = yield* B.observe
      assert.deepEqual(finalB.active, [a, b, marker])
      assert.deepEqual(finalB.clicks, [41])
      assert.deepEqual(finalB.archives, [])
      assert.deepEqual(finalB.journal.slice(0, marked.journal.length), marked.journal)
      const id = JSON.parse(finalB.journal[marked.journal.length]!).record.msg.id
      assert(typeof id === "string" && id.length > 0)
      const prior = [...B.plan, markerCall]
      assert(!prior.some(call => call[0] === id))
      checkLog(finalB.journal, "dark", [...prior, [id, "undoArchive", { edit: 41 }, a, event("restored", a)]])
      assert.deepEqual(yield* reopened.observe, restored)
      assert.deepEqual([...requests], [41])
      assert.deepEqual(A.entries(), { archives: [], clicks: [] })
    })).pipe(Effect.timeout("10 seconds")))
  })
}

test("a switch before recovery: refuse the other notebook both before and after a matching Archive", async t => {
  const root = mkdtempSync(join(tmpdir(), "early-switch-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const A = yield* prepare(join(root, "A"), 7)
    const B = yield* watch(root)
    assert.notEqual(A.notebook, B.notebook)
    checkLog(B.ready, "dark", [])
    const desk = editor(A.host)
    desk.select(B.host)
    yield* B.host.client("a").operations.save({ text })
    yield* B.host.client("b").operations.save({ text })
    for (const exists of [false, true]) {
      if (exists) yield* B.host.client("007").operations.archive({ id: 7 })
      const before = yield* B.observe
      checkLog(before.journal, "dark", exists ? [...saves, archive("007", 7, 41)] : saves)
      assert.deepEqual(before.archives, exists ? [7] : [])
      assert.deepEqual(before.clicks, [])
      assert.deepEqual(before.active, exists ? [b] : [a, b])
      const result = yield* Effect.result(desk.recoverUndo(A.request.pending, A.request.note))
      assert.deepEqual(yield* B.observe, before)
      check(A, yield* A.observe, A.ready, 0)
      assert.equal(result._tag, "Failure")
      assert.deepEqual(result.failure, A.request.pending)
    }
  })).pipe(Effect.timeout("10 seconds")))
})
