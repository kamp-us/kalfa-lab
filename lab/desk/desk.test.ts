import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { Effect, Fiber, Schema, type Scope } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import type { Program } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { ArchiveEdit, Desk, DeskLive, Unavailable } from "../../examples/desk/Desk.ts"
import { editor } from "../../examples/desk/button.ts"
import { NotActive } from "../../examples/notes/find/Notes.ts"
import { Manual } from "./manual.ts"

function invalid(client: Program.Client<typeof Desk>) {
  // @ts-expect-error no draft submissions while typing
  client.operations.type("x")
  // @ts-expect-error the editor must submit text
  client.operations.save()
  // @ts-expect-error a note number is not an Archive action
  client.operations.undoArchive({ edit: 7 })
  // @ts-expect-error an edit in another history cannot stand in for an Archive
  client.operations.undoArchive({ edit: Schema.Int.pipe(Schema.brand("OtherEdit")).make(41) })
  // @ts-expect-error no implicit latest
  client.operations.undoArchive({})
}

const run = <A, E>(job: Effect.Effect<A, E, Scope.Scope>) =>
  Effect.runPromise(Effect.scoped(job).pipe(Effect.timeout("5 seconds")))
const target = (n: number) => ({ edit: ArchiveEdit.make(n) })
const milk = { id: 7, text: "milk" }
const unavailable = new Unavailable()
const event = (name: string, data: unknown) => [{ _tag: "event", name, data }]
const logKey = JSON.stringify(["Desk", "log"])

// Compare both sides to the intended actions, not just to each other.
type Step = [operation: string, input: unknown, reply: unknown, events: unknown[] | "refused"]
async function verify(journal: ReturnType<typeof memoryJournal>, plan: Step[]) {
  const log = await journal.read(logKey, 0)
  assert.equal(log._tag, "read")
  const records = log.entries.map(e => JSON.parse(e.record).record)
  const calls = records.filter(r => r.msg?._tag === "call").map(r => r.msg)
  const answers = records.filter(r => r.msg?._tag === "step_ok" || r.msg?._tag === "step_err")
  assert.equal(calls.length, plan.length)
  assert.equal(answers.length, plan.length)
  assert.equal(new Set(calls.map(c => c.id)).size, plan.length)
  for (const [i, [operation, input, reply, events]] of plan.entries()) {
    const call = calls[i], answer = answers[i]
    assert.deepEqual([call.operation, call.input], [operation, input])
    const { cmd } = answer.msg
    assert.deepEqual([cmd.id, cmd.operation, cmd.input], [call.id, operation, input])
    assert.equal(records.filter(r => r._tag === "applied" && r.sourceId === answer.id).length, 1)
    if (events === "refused") {
      assert.equal(answer.msg._tag, "step_err")
      assert.deepEqual(answer.msg.error, { _tag: "declined", reply })
    } else {
      assert.equal(answer.msg._tag, "step_ok")
      assert.deepEqual(answer.msg.value.reply, reply)
      assert.deepEqual(answer.msg.value.events, events, `wrong events at ${operation} ${i}`)
    }
  }
  return calls.map(c => c.id)
}
const save = (note: typeof milk): Step => ["save", { text: note.text }, note, event("saved", note)]
const archive = (id: number, edit: number): Step => ["archive", { id }, target(edit), event("archived", { id })]
const undo = (edit: number, note: typeof milk): Step => ["undoArchive", target(edit), note, event("restored", note)]
const stale = (edit: number): Step => ["undoArchive", target(edit), { _tag: "Unavailable" }, "refused"]

for (const [name, setup] of [["manual", Manual], ["library", DeskLive]] as const) {
  test(`${name}: exit after persisting Undo, recover before retry in a fresh process`, () => {
    const dir = mkdtempSync(join(tmpdir(), "desk-"))
    try {
      for (const phase of ["stop", "recover"]) {
        const child = spawnSync(process.execPath, [join(import.meta.dirname, "restart.ts"), name, dir, phase],
          { encoding: "utf8", timeout: 10000 })
        assert.ifError(child.error)
        assert.equal(child.status, phase === "stop" ? 17 : 0, child.stderr)
      }
    } finally { rmSync(dir, { recursive: true, force: true }) }
  })

  test(`${name}: typing is local, Undo keeps a later submission and both drafts`, async () => {
    const journal = memoryJournal({ fenced: true })
    const bread = { id: 8, text: "bread" }, tea = { id: 9, text: "tea" }
    await run(Effect.gen(function* () {
      const host = yield* open(Desk, setup, journal)
      const me = editor(host.client()), other = editor(host.client())
      const read = () => Effect.promise(() => journal.read(logKey, 0))
      const before = structuredClone(yield* read())
      assert.equal(before._tag, "read")
      me.type("x")
      other.type("bread")
      me.type("")
      me.type("milk")
      assert.deepEqual([me.text(), other.text()], ["milk", "bread"])
      assert.deepEqual(yield* read(), before)
      assert.deepEqual(Object.keys(host.client().outputs), ["active"])
      assert.deepEqual(yield* me.submit(), milk)
      me.type("tea")
      const button = yield* me.archive(7)
      assert.deepEqual([me.text(), other.text()], ["tea", "bread"], "Archive changed a draft")
      assert.deepEqual([button.message, button.label], ["Note archived", "Undo"])
      assert.deepEqual(yield* host.client().outputs.active, [])
      assert.deepEqual(yield* other.submit(), bread)
      other.type("unsubmitted")
      assert.deepEqual(yield* button.run, milk)
      assert.deepEqual([me.text(), other.text()], ["tea", "unsubmitted"])
      assert.deepEqual(yield* host.client().outputs.active, [milk, bread])
      assert.deepEqual(yield* me.submit(), tea)
      assert.deepEqual(yield* host.client().outputs.active, [milk, bread, tea])
    }))
    await verify(journal, [save(milk), archive(7, 41), save(bread), undo(41, milk), save(tea)])
  })

  test(`${name}: a second Archive of 7 must not take 8 or offer a new Undo`, async () => {
    const journal = memoryJournal({ fenced: true })
    const bread = { id: 8, text: "bread" }
    const missing = { _tag: "NotActive", id: 7 }
    await run(Effect.gen(function* () {
      const host = yield* open(Desk, setup, journal)
      const reader = host.client(), me = editor(host.client()), other = editor(host.client())
      yield* reader.operations.save({ text: "milk" })
      yield* reader.operations.save({ text: "bread" })
      const first = yield* me.archive(7)
      other.type("still typing")
      assert.deepEqual(yield* Effect.flip(other.archive(7)), new NotActive({ id: 7 }))
      assert.equal(other.text(), "still typing")
      assert.deepEqual(yield* reader.outputs.active, [bread])
      assert.deepEqual(yield* first.run, milk)
      assert.deepEqual(yield* reader.outputs.active, [milk, bread])
    }))
    await verify(journal, [save(milk), save(bread), archive(7, 41),
      ["archive", { id: 7 }, missing, "refused"], undo(41, milk)])
  })

  test(`${name}: archive the middle note and restore it between its neighbors`, async () => {
    const journal = memoryJournal({ fenced: true })
    const bread = { id: 8, text: "bread" }, tea = { id: 9, text: "tea" }
    await run(Effect.gen(function* () {
      const host = yield* open(Desk, setup, journal)
      const reader = host.client(), me = editor(host.client())
      for (const note of [milk, bread, tea]) {
        me.type(note.text)
        assert.deepEqual(yield* me.submit(), note)
      }
      const message = yield* me.archive(8)
      assert.deepEqual(yield* reader.outputs.active, [milk, tea])
      assert.deepEqual(yield* message.run, bread, "Undo returned the wrong archived note")
      assert.deepEqual(yield* reader.outputs.active, [milk, bread, tea])
      assert.deepEqual(yield* reader.operations.search({ text: "bread" }), [bread])
    }))
    await verify(journal, [save(milk), save(bread), save(tea), archive(8, 41), undo(41, bread),
      ["search", { text: "bread" }, [bread], []]])
  })

  for (const order of ["first", "last"]) {
    test(`${name}: overlapping archives of identical text, undo ${order} message first`, async () => {
      const journal = memoryJournal({ fenced: true })
      const waiting = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
      const twin = { id: 8, text: "milk" }
      const earlier = order === "first"
      await run(Effect.gen(function* () {
        const host = yield* open(Desk, setup, {
          ...journal,
          appendFenced: async (stream, batch, expected) => {
            if (batch.some(line => {
              const msg = JSON.parse(line).record.msg
              return msg?._tag === "step_ok" && msg.cmd.operation === "archive" && msg.cmd.input.id === 7
            })) {
              waiting.resolve()
              await release.promise
            }
            return journal.appendFenced(stream, batch, expected)
          },
        })
        const reader = host.client()
        assert.deepEqual(yield* reader.operations.save({ text: "milk" }), milk)
        assert.deepEqual(yield* reader.operations.save({ text: "milk" }), twin)
        const a = yield* Effect.forkChild(editor(host.client()).archive(7))
        yield* Effect.promise(() => waiting.promise)
        const started = Promise.withResolvers<void>()
        const secondArchive = Effect.suspend(() => {
          started.resolve()
          return editor(host.client()).archive(8)
        })
        const b = yield* Effect.forkChild(secondArchive, { startImmediately: true })
        yield* Effect.promise(() => started.promise)
        release.resolve()
        const first = yield* Fiber.join(a), second = yield* Fiber.join(b)
        assert.deepEqual(yield* reader.outputs.active, [])
        assert.deepEqual(yield* (earlier ? first : second).run, earlier ? milk : twin)
        assert.deepEqual(yield* reader.outputs.active, [earlier ? milk : twin])
        assert.deepEqual(yield* (earlier ? second : first).run, earlier ? twin : milk)
        assert.deepEqual(yield* reader.outputs.active, [milk, twin])
      }).pipe(Effect.ensuring(Effect.sync(() => release.resolve()))))
      const clicks = [undo(41, milk), undo(42, twin)]
      await verify(journal, [save(milk), save(twin), archive(7, 41), archive(8, 42),
        ...(earlier ? clicks : clicks.toReversed())])
    })
  }

  test(`${name}: refusing after staging Undo does not lose the action or publish a restoration`, async () => {
    const journal = memoryJournal({ fenced: true })
    let staged = false
    const refuse = Desk.implement(env => Effect.map(setup(env), ({ operations, outputs }) => ({
      operations: {
        ...operations,
        undoArchive: (input: typeof Desk.operations.undoArchive.input.Type) =>
          Effect.flatMap(operations.undoArchive(input), note => {
            assert.deepEqual(note, milk)
            staged = true
            return Effect.fail(new Unavailable())
          }),
      },
      outputs,
    })))
    await run(Effect.gen(function* () {
      const host = yield* open(Desk, refuse, journal)
      const client = host.client()
      assert.deepEqual(yield* client.operations.save({ text: "milk" }), milk)
      const message = yield* editor(client).archive(7)
      assert.deepEqual(yield* Effect.flip(message.run), unavailable)
      assert(staged)
      assert.deepEqual(yield* host.client().outputs.active, [])
    }))
    await run(Effect.gen(function* () {
      const host = yield* open(Desk, setup, journal)
      assert.deepEqual(yield* host.client().outputs.active, [])
      assert.deepEqual(yield* host.client().operations.undoArchive(target(41)), milk)
      assert.deepEqual(yield* host.client().outputs.active, [milk])
    }))
    await verify(journal, [save(milk), archive(7, 41), stale(41), undo(41, milk)])
  })

  test(`${name}: two clicks, a new Archive of the same note and an old retry`, async () => {
    const journal = memoryJournal({ fenced: true })
    const start = open(Desk, setup, journal)
    const winner = await run(Effect.gen(function* () {
      const host = yield* start
      const me = host.client(), other = host.client()
      yield* me.operations.save({ text: "milk" })
      const old = yield* editor(me).archive(7)
      assert.deepEqual(yield* Effect.flip(other.operations.archive({ id: 7 })), new NotActive({ id: 7 }))
      assert.deepEqual(yield* other.operations.search({ text: "milk" }), [])
      const click = (id: string) => Effect.result(host.client(id).operations.undoArchive(target(41)))
      const [a, b] = yield* Effect.all([click("left"), click("right")], { concurrency: 2 })
      const success = a._tag === "Success" ? a : b
      const refusal = a._tag === "Failure" ? a : b
      assert.equal(success._tag, "Success")
      assert.deepEqual(success.success, milk)
      assert.equal(refusal._tag, "Failure")
      assert.deepEqual(refusal.failure, unavailable)
      assert.deepEqual(yield* me.outputs.active, [milk])
      const next = yield* editor(other).archive(7)
      assert.deepEqual(yield* Effect.flip(old.run), unavailable)
      assert.deepEqual(yield* me.outputs.active, [])
      assert.deepEqual(yield* next.run, milk)
      assert.deepEqual(yield* me.outputs.active, [milk])
      assert.deepEqual(yield* other.operations.archive({ id: 7 }), target(43))
      return a._tag === "Success" ? "left" : "right"
    }))
    await run(Effect.gen(function* () {
      const host = yield* start
      const before = structuredClone(yield* Effect.promise(() => journal.read(logKey, 0)))
      assert.deepEqual(yield* host.client(winner).operations.undoArchive(target(41)), milk)
      const loser = host.client(winner === "left" ? "right" : "left")
      assert.deepEqual(yield* Effect.flip(loser.operations.undoArchive(target(41))), unavailable)
      assert.deepEqual(yield* Effect.promise(() => journal.read(logKey, 0)), before)
      assert.deepEqual(yield* host.client().outputs.active, [])
      assert.deepEqual(yield* host.client().operations.undoArchive(target(43)), milk)
      assert.deepEqual(yield* host.client().outputs.active, [milk])
    }))
    const ids = await verify(journal, [save(milk), archive(7, 41),
      ["archive", { id: 7 }, { _tag: "NotActive", id: 7 }, "refused"],
      ["search", { text: "milk" }, [], []], undo(41, milk), stale(41),
      archive(7, 42), stale(41), undo(42, milk), archive(7, 43), undo(43, milk)])
    assert.deepEqual(ids.slice(4, 6), [winner, winner === "left" ? "right" : "left"])
  })
}
