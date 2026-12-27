import assert from "node:assert/strict"
import { memoryJournal } from "@kampus/tea/mem"
import { Program } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { Cause, Deferred, Effect, Exit, Fiber, Schema } from "effect"
import { Notes, NotesLive, type Notebook } from "./Notes.ts"
import { saveMilk } from "./caller.ts"

type Handlers = Program.Handlers<typeof Notes>
type HandleSave = Handlers["operations"]["save"]
type Save = Effect.Success<ReturnType<typeof NotesLive>>["operations"]["save"]
type Call = ReturnType<typeof saveMilk>
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false
type Expect<T extends true> = T
type Contract = [
  Expect<Equal<keyof Parameters<typeof Program.make>[1], "args" | "operations" | "events" | "outputs">>,
  Expect<Effect.Success<ReturnType<typeof NotesLive>> extends Handlers ? true : false>,
  Expect<Equal<Parameters<HandleSave>, Parameters<Notebook["operations"]["save"]>>>,
  Expect<Equal<Parameters<Save>[0], { readonly text: string }>>,
  Expect<Equal<Effect.Error<ReturnType<Save>>, { readonly _tag: "InvalidNote" }>>,
  Expect<Equal<Effect.Success<ReturnType<HandleSave>>, Effect.Success<ReturnType<Notebook["operations"]["save"]>>>>,
  Expect<Equal<Effect.Success<ReturnType<HandleSave>>, { readonly id: number; readonly text: string }>>,
  Expect<Equal<Effect.Error<ReturnType<HandleSave>>, { readonly _tag: "InvalidNote" }>>,
  Expect<Equal<Effect.Success<Call>, number>>,
  Expect<Equal<Effect.Services<Call>, never>>,
]

const { args, operations, events, outputs } = Notes
function mistakes(notes: Notebook, { emit }: Parameters<typeof NotesLive>[0]) {
  const extra = { args, operations, events, outputs, needs: [] }
  // @ts-expect-error four maps, even through a variable
  Program.make("Notes", extra)
  // @ts-expect-error the caller cannot see the private counter
  notes.outputs.ids
  // @ts-expect-error only a string is valid here
  notes.operations.save({ text: 3 })
  // @ts-expect-error a saved event needs the note ID
  emit("saved", { text: "milk" })
  // @ts-expect-error the implementation must return the note
  Notes.implement(() => Effect.succeed({ operations: { save: () => Effect.void }, outputs: { active: Effect.succeed([]) } }))
  // @ts-expect-error the handler has to return the note, not its ID
  const bad: HandleSave = () => Effect.succeed(7)
  // @ts-expect-error only the host can report this failure
  const wrong: HandleSave = () => Effect.fail({ _tag: "OutcomeUnknown" } as const)
  // @ts-expect-error the caller must account for host failures as well
  const narrow: Effect.Effect<number, { _tag: "InvalidNote" }> = saveMilk(notes)
  // @ts-expect-error the save handler is required
  Notes.implement(() => Effect.succeed({ operations: {}, outputs: { active: Effect.succeed([]) } }))
}

const fresh = () => memoryJournal({ fenced: true })
const log = (journal: ReturnType<typeof fresh>) => Effect.promise(async () => {
  const read = await journal.read(JSON.stringify(["Notes", "log"]), 0)
  assert.equal(read._tag, "read")
  return read.entries.map(r => JSON.parse(r.record).record)
})
const milk = { text: "milk" }
const note = { id: 7, ...milk }
const id = "original"
const blank = "blank"

// Pause before storing the applied change. A successful handler return is too early.
const timing = Effect.gen(function* () {
  const memory = fresh()
  const blocked = yield* Deferred.make<void>()
  const release = Promise.withResolvers<void>()
  let answer: string | undefined
  const host = yield* open(Notes, NotesLive, {
    ...memory,
    appendFenced: async (key, records, expected) => {
      for (const row of records) {
        const r = JSON.parse(row).record
        if (r.msg?._tag === "step_ok") answer = r.id
        if (answer && r._tag === "applied" && r.sourceId === answer) {
          Deferred.doneUnsafe(blocked, Effect.void)
          await release.promise
        }
      }
      return memory.appendFenced(key, records, expected)
    },
  })
  const caller = yield* Effect.forkChild(saveMilk(host.client()))
  try {
    yield* Deferred.await(blocked)
    assert.equal(caller.pollUnsafe(), undefined)
    assert.equal((yield* log(memory)).some(r => r._tag === "applied" && r.sourceId === answer), false)
  } finally { release.resolve() }
  assert.equal(yield* Fiber.join(caller), 7)
  assert.deepEqual(yield* host.client().outputs.active, [note])
})

// No projection. Read the three original replies in reverse after closing the host.
const memory = fresh()
const Quiet = Program.make("Notes", { args, operations, events, outputs: {} })
const quiet = Quiet.implement(env => Effect.map(NotesLive(env), h => ({ operations: h.operations, outputs: {} })))
const last = "last"
const accept = Effect.gen(function* () {
  const host = yield* open(Quiet, quiet, memory)
  const save = (key: string) => host.client(key).operations.save
  assert.deepEqual(yield* save(id)(milk), note)
  assert.deepEqual(yield* Effect.flip(save(blank)({ text: " " })), { _tag: "InvalidNote" })
  assert.deepEqual(yield* save(last)(milk), { id: 8, ...milk })
  const error = (yield* log(memory)).find(r => r.msg?._tag === "step_err").msg
  assert.equal(error.cmd.id, blank)
  assert.deepEqual(error.error.reply, { _tag: "InvalidNote" })
})
const recover = Effect.gen(function* () {
  const host = yield* open(Quiet, quiet, memory)
  const before = yield* log(memory)
  const save = (key: string) => host.client(key).operations.save
  assert.deepEqual(yield* save(last)(milk), { id: 8, ...milk })
  assert.deepEqual(yield* Effect.flip(save(blank)({ text: " " })), { _tag: "InvalidNote" })
  assert.deepEqual(yield* save(id)(milk), note)
  assert.deepEqual(yield* log(memory), before)
})

// A new decoder cannot read the recorded note. This must not turn into a fresh Save.
const upgrade = Effect.gen(function* () {
  const Updated = Program.make("Notes", { args, events, outputs, operations: {
    save: { ...operations.save, success: Schema.Struct({ id: Schema.Int, text: Schema.String, title: Schema.String }) },
  } })
  const next = Updated.implement(env => Effect.map(NotesLive(env), h => ({
    outputs: h.outputs,
    operations: { save: (input: typeof milk) => Effect.map(h.operations.save(input), n => ({ ...n, title: n.text })) },
  })))
  const host = yield* open(Updated, next, memory)
  const before = yield* log(memory)
  assert.deepEqual(yield* Effect.flip(host.client(id).operations.save(milk)), { _tag: "ReplyUnreadable", id })
  assert.deepEqual(yield* log(memory), before)
})

// Deliberately cross the TypeScript boundary as a JavaScript consumer could.
const invalid = Effect.gen(function* () {
  for (const bad of ["input", "success", "error", "defect"]) {
    const memory = fresh()
    let calls = 0
    const broken = Notes.implement(env => Effect.map(NotesLive(env), h => ({
      outputs: h.outputs,
      operations: { save: Effect.fn(function* (input: typeof milk) {
        calls++
        const saved = yield* h.operations.save(input)
        if (bad === "defect") return yield* Effect.die(Error("handler died"))
        if (bad === "error") return yield* Effect.fail({ _tag: "Unexpected" } as never)
        if (bad === "success") return saved.id as never
        return saved
      }) },
    })))
    const host = yield* open(Notes, broken, memory)
    const problem = yield* Effect.flip(host.client(id).operations.save(bad === "input" ? { text: 3 } as never : milk))
    assert.equal(problem._tag, bad === "input" ? "NotAccepted" : "OutcomeUnknown")
    assert.equal(calls, bad === "input" ? 0 : 1)
    const rows = yield* log(memory)
    assert.equal(rows.filter(r => r.msg?._tag === "call").length, calls)
    assert(!rows.some(r => r.msg?._tag === "step_ok" || r.msg?._tag === "step_err"))
    assert.deepEqual(rows.find(r => r._tag === "birth").state.cells, {})
    for (const row of rows) if (row._tag === "applied") {
      assert.equal(rows.find(r => r.id === row.sourceId).msg._tag, "call")
    }
  }
})

// This is an open failure, not a requirement that setup should run.
const missing = Effect.gen(function* () {
  const memory = fresh()
  let entered = 0
  const broken = Notes.implement(env => Effect.map(NotesLive(env), handlers => {
    entered++
    assert(Reflect.deleteProperty(handlers.operations, "save"))
    return handlers
  }))
  const result = yield* Effect.exit(open(Notes, broken, memory))
  assert(Exit.isFailure(result))
  const problem = Cause.squash(result.cause)
  assert(problem instanceof TypeError)
  assert.match(problem.message, /save/)
  assert.equal(entered, 1)
  assert.deepEqual(yield* log(memory), [])
  console.log("OPEN: missing handler rejected before journal open, but setup already ran once")
})

// Control: an ID on its own is a submission, not a safe lookup. A fresh
// notebook can answer 7 too, by performing a second physical Save.
const replacement = Effect.gen(function* () {
  const other = fresh()
  const host = yield* open(Notes, NotesLive, other)
  // A raw ID from JavaScript must not turn a lookup into a submission.
  const before = yield* log(other)
  for (const bad of [id, undefined]) {
    const result = yield* Effect.exit(Effect.suspend(() => host.recover(bad as never).operations.save(milk)))
    assert(Exit.isFailure(result))
    assert.deepEqual(yield* log(other), before)
  }
  assert.equal(yield* saveMilk(host.client(id)), 7)
  assert.deepEqual(yield* host.client().outputs.active, [note])
  for (const journal of [memory, other]) {
    const copies = (yield* log(journal)).filter(r => r.msg?._tag === "step_ok" && r.msg.cmd.id === id)
    assert.equal(copies.length, 1)
  }
  console.log("CAUGHT: submitting the same ID to a replacement notebook created another note 7")
})

for (const test of [timing, accept, recover, upgrade, invalid, missing, replacement]) {
  await Effect.runPromise(Effect.scoped(test).pipe(Effect.timeout("5 seconds")))
}
console.log("Checked reply timing, no shared output, reverse lookup, unreadable reply and invalid values")
