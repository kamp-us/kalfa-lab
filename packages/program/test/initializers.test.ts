import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import { memoryJournal } from "@kampus/tea/mem"
import type { StoreFailed } from "@kampus/tea/effect"
import type { FencedJournal } from "@kampus/tea/persistence"
import { Program, State } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { Effect, Option, Schema, type Scope } from "effect"
import { Notes, NotesLive } from "./Notes.ts"
import { ImportNotes, Markdown, Rules } from "./Import.ts"
import { saveMilk } from "./caller.ts"

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "notes-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const write = (name: string, text: string) => writeFileSync(join(dir, name), text)
  write("notes.md", "cart\nlogin")
  write("policy.md", "allow")
  const reads: string[] = []
  const read = (name: string) => {
    reads.push(name)
    return readFileSync(join(dir, name), "utf8").split("\n")
  }
  // A FencedJournal has no open method. Observe even the first read, not just a nonempty log.
  const base = memoryJournal({ fenced: true })
  const calls: string[] = []
  const journal = new Proxy(base, {
    get(target, key) {
      const value = Reflect.get(target, key)
      if (typeof value !== "function") return value
      return (...args: unknown[]) => {
        calls.push(String(key))
        return Reflect.apply(value, target, args)
      }
    },
  })
  const run = <A, E>(job: Effect.Effect<A, E, Scope.Scope | Markdown | Rules>) => Effect.runPromise(job.pipe(
    Effect.provideService(Markdown, read),
    Effect.provideService(Rules, lines => lines[0] === "allow"),
    Effect.scoped, Effect.timeout("5 seconds"),
  ))
  const inspect = async () => {
    const log = await base.read(JSON.stringify(["Notes", "log"]), 0)
    assert.equal(log._tag, "read")
    return log.entries.map(row => JSON.parse(row.record).record)
  }
  return { read, reads, write, journal, calls, run, inspect }
}

for (const source of ["direct", "optional service"]) {
  test(`construction before a missing Save: ${source}`, async t => {
    const { read, reads, journal, calls } = fixture(t)
    let constructed = 0
    const broken = Notes.implement(Effect.fn(function* (env) {
      const handlers = yield* NotesLive(env)
      constructed++
      const files = yield* Effect.serviceOption(Markdown)
      const load = source === "direct" ? read : Option.getOrUndefined(files)
      load?.("notes.md")
      load?.("policy.md")
      assert(Reflect.deleteProperty(handlers.operations, "save"))
      return handlers
    }))
    const start = open(Notes, broken, journal).pipe(Effect.provideService(Markdown, read), Effect.scoped)
    await assert.rejects(Effect.runPromise(start), /save/)
    assert.equal(constructed, 1)
    assert.deepEqual(calls, [])
    t.diagnostic(`${constructed} construction, ${reads.length} file reads, ${calls.length} journal calls`)
    assert.deepEqual(reads, source === "direct" ? ["notes.md", "policy.md"] : [])
  })
}

const imported = [{ id: 7, text: "cart" }, { id: 8, text: "login" }]
const files = ["notes.md", "policy.md"]
for (const existing of [false, true]) {
  test(`delete Save after both registrations: ${existing ? "live update" : "new notebook"}`, async t => {
    const { reads, journal, calls, run } = fixture(t)
    let built = 0
    const broken = Notes.implement(Effect.fn(function* (env) {
      const handlers = yield* ImportNotes(env)
      built++
      assert(Reflect.deleteProperty(handlers.operations, "save"))
      return handlers
    }))
    await run(Effect.gen(function* () {
      const original = existing ? (yield* open(Notes, ImportNotes, journal)).client() : undefined
      if (original) {
        assert.deepEqual(yield* original.outputs.active, imported)
        assert.deepEqual(reads, files)
        assert(calls.includes("appendFenced"))
      }
      reads.length = calls.length = 0
      yield* Effect.promise(() => assert.rejects(run(open(Notes, broken, journal)), /save/))
      assert.equal(built, 1)
      assert.deepEqual(reads, [])
      assert.deepEqual(calls, [])
      t.diagnostic(`${built} construction, ${reads.length} file reads, ${calls.length} journal calls`)
      if (original) {
        assert.equal(yield* saveMilk(original), 9)
        assert.deepEqual(yield* original.outputs.active, [...imported, { id: 9, text: "milk" }])
      }
    }))
  })
}

test("successful creation imports once, even when the sources change", async t => {
  const { reads, journal, write, run, inspect } = fixture(t)
  const start = open(Notes, ImportNotes, journal)
  await run(Effect.gen(function* () {
    const notes = (yield* start).client()
    assert.deepEqual(yield* notes.outputs.active, imported)
    assert.equal(yield* saveMilk(notes), 9)
  }))
  assert.deepEqual(reads, files)
  const before = await inspect()
  const creations = before.filter(r => r.msg?._tag === "init_ok")
  assert.equal(creations.length, 1)
  assert.deepEqual(creations[0].msg.cells, { '["ids"]': 9, '["notes"]': imported, '["policy"]': true })
  const saved = before.filter(r => r.msg?._tag === "step_ok").flatMap(r => r.msg.value.events)
  assert.deepEqual(saved, [{ _tag: "event", name: "saved", data: { id: 9, text: "milk" } }])
  write("notes.md", "rice")
  write("policy.md", "deny")
  reads.length = 0
  const active = Effect.flatMap(start, host => host.client().outputs.active)
  assert.deepEqual(await run(active), [...imported, { id: 9, text: "milk" }])
  assert.deepEqual(reads, [])
  assert.deepEqual(await inspect(), before)
  write("policy.md", "allow")
  const fresh = open(Notes, ImportNotes, memoryJournal({ fenced: true }))
  assert.deepEqual(await run(Effect.flatMap(fresh, host => host.client().outputs.active)), [{ id: 7, text: "rice" }])
  assert.deepEqual(reads, files)
})

test("Policy rejection keeps the imported notes and IDs out of the journal", async t => {
  const { journal, write, run, reads, inspect } = fixture(t)
  const start = open(Notes, ImportNotes, journal)
  write("policy.md", "deny")
  assert.deepEqual(await run(Effect.flip(start)), { _tag: "PolicyRejected" })
  assert.deepEqual(reads, files)
  const pending = await inspect()
  assert.deepEqual(pending.map(r => r._tag), ["birth"])
  assert.equal(pending[0].owed.length, 1)
  assert.equal(pending[0].state.cells, null)
  assert(!JSON.stringify(pending).includes("cart"))
  // Replacing the implementation with a valid Save but no import can't skip pending creation.
  await assert.rejects(run(open(Notes, NotesLive, journal)), /initializers/)
  assert.deepEqual(await inspect(), pending)
  write("notes.md", "rice\n ")
  assert.deepEqual(await run(Effect.flip(start)), { _tag: "InvalidNote" })
  assert.deepEqual(reads, [...files, "notes.md"])
  assert.deepEqual(await inspect(), pending)
  write("policy.md", "allow")
  write("notes.md", "rice")
  assert.deepEqual(await run(Effect.flatMap(start, host => host.client().outputs.active)), [{ id: 7, text: "rice" }])
  assert.deepEqual(reads, [...files, "notes.md", ...files])
  const rows = await inspect()
  assert.equal(rows.filter(r => r._tag === "birth").length, 1)
  assert.equal(rows.filter(r => r._tag === "confirmed").length, 1)
})

test("a saved import survives a lost acknowledgement without reading the files again", async t => {
  const { journal, write, run, reads, inspect } = fixture(t)
  let cuts = 0
  const attempt = open(Notes, ImportNotes, {
    ...journal,
    appendFenced: async (key, rows, expected) => {
      const result = await journal.appendFenced(key, rows, expected)
      if (!rows.some(row => JSON.parse(row).record.msg?._tag === "init_ok")) return result
      assert.equal(result._tag, "appended")
      cuts++
      return { _tag: "journal_io", operation: "append", uncertain: true, message: "lost import acknowledgement" }
    },
  })
  const error = await run(Effect.flip(attempt))
  assert.equal(error._tag, "StoreFailed")
  assert.equal(error.operation, "save")
  assert.equal(cuts, 1)
  assert.deepEqual(reads, files)
  const pending = await inspect()
  assert.equal(pending.filter(r => r.msg?._tag === "init_ok").length, 1)
  assert(!pending.some(r => r._tag === "confirmed"))
  reads.length = 0
  write("notes.md", "rice")
  write("policy.md", "deny")
  const reopen = open(Notes, ImportNotes, journal)
  const result = await run(Effect.result(Effect.flatMap(reopen, host => host.client().outputs.active)))
  t.diagnostic(`Reopen: ${result._tag === "Failure" ? result.failure._tag : "ready"}, ${reads.length} file reads`)
  assert.deepEqual(reads, [])
  assert.equal(result._tag, "Success")
  assert.deepEqual(result.success, imported)
  const after = await inspect()
  const answers = after.filter(r => r.msg?._tag === "init_ok")
  assert.equal(answers.length, 1)
  assert.equal(after.filter(r => r._tag === "applied" && r.sourceId === answers[0].id).length, 1)
  assert.equal(after.filter(r => r._tag === "confirmed").length, 1)
})

for (const cut of ["load after birth", "before answer", "before apply", "lost apply", "before confirmation", "lost confirmation"]) {
  test(`import storage failure: ${cut}`, async t => {
    const { journal, reads, write, run, inspect } = fixture(t)
    let born = false, hits = 0
    const broken: FencedJournal = {
      ...journal,
      read: async (...args) => {
        if (born && cut === "load after birth" && !hits) {
          hits++
          return { _tag: "journal_io", operation: "read", uncertain: false, message: cut }
        }
        return journal.read(...args)
      },
      appendFenced: async (key, rows, expected) => {
        const records = rows.map(row => JSON.parse(row).record)
        const append = () => journal.appendFenced(key, rows, expected)
        if (records.some(r => r._tag === "birth")) born = true
        const target = records.some(r => r.msg?._tag === "init_ok") ? "answer"
          : records.some(r => r._tag === "applied") ? "apply"
          : records.some(r => r._tag === "confirmed") ? "confirmation" : undefined
        if (!target || hits || !cut.endsWith(target)) return append()
        hits++
        const lost = cut.startsWith("lost")
        if (lost) assert.equal((await append())._tag, "appended")
        return { _tag: "journal_io", operation: "append", uncertain: lost, message: cut }
      },
    }
    const failure = await run(Effect.flip(open(Notes, ImportNotes, broken)))
    assert.equal(hits, 1)
    assert.equal(failure._tag, "StoreFailed")
    assert.equal(failure.operation, cut === "load after birth" ? "load" : "save")
    assert.deepEqual(reads, cut === "load after birth" ? [] : files)
    const saved = cut !== "before answer" && cut !== "load after birth"
    const before = await inspect()
    assert.equal(before.filter(r => r.msg?._tag === "init_ok").length, saved ? 1 : 0)
    reads.length = 0
    write("notes.md", "rice")
    write("policy.md", "deny")
    const active = Effect.flatMap(open(Notes, ImportNotes, journal), h => h.client().outputs.active)
    if (!saved) {
      assert.deepEqual(await run(Effect.flip(active)), { _tag: "PolicyRejected" })
      assert.deepEqual(reads, files)
      assert.deepEqual(await inspect(), before)
      write("policy.md", "allow")
      reads.length = 0
    }
    assert.deepEqual(await run(active), saved ? imported : [{ id: 7, text: "rice" }])
    assert.deepEqual(reads, saved ? [] : files)
    const after = await inspect()
    const answers = after.filter(r => r.msg?._tag === "init_ok")
    assert.equal(answers.length, 1)
    assert.equal(after.filter(r => r._tag === "applied" && r.sourceId === answers[0].id).length, 1)
    assert.equal(after.filter(r => r._tag === "confirmed").length, 1)
  })
}

// All three types come from the author code, including the library nested inside State.Struct.
type Equal<A, B> = [A, B] extends [B, A] ? true : false
type Expect<T extends true> = T
function types({ emit }: Parameters<typeof ImportNotes>[0]) {
  const start = open(Notes, ImportNotes, memoryJournal({ fenced: true }))
  type Checks = [
    Expect<Equal<Effect.Services<typeof start>, Scope.Scope | Markdown | Rules>>,
    Expect<Equal<Effect.Error<typeof start>, StoreFailed | { readonly _tag: "InvalidNote" } | { readonly _tag: "PolicyRejected" }>>,
    Expect<Equal<Effect.Error<ReturnType<Effect.Success<ReturnType<typeof ImportNotes>>["operations"]["save"]>>, { readonly _tag: "InvalidNote" }>>,
  ]
  // @ts-expect-error providing Notes' service alone leaves Policy's dependency unsatisfied
  Effect.runPromise(Effect.scoped(Effect.provideService(start, Markdown, () => [])))
  // @ts-expect-error construction can't require a file reader
  Notes.implement(env => Effect.andThen(Markdown, NotesLive(env)))
  // @ts-expect-error creation can't register another initializer
  Program.addInitializer(Program.addInitializer(Effect.void))
  // @ts-expect-error creation can't emit a saved event
  Program.addInitializer(emit("saved", { id: 7, text: "cart" }))
  // @ts-expect-error build state during construction, not during creation
  Program.addInitializer(Effect.asVoid(State.make(Schema.String, "")))
}
