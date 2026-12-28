import assert from "node:assert/strict"
import test from "node:test"
import { Effect } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import { open } from "@kalfa/program/lab"
import { Brief, type Reader, using } from "./Brief.ts"

// TypeScript sees a required argument. It doesn't know which book the caller intended.
const forwarded = (...args: [Reader]) => using(...args)
function typeChecks(active: Reader, text: Effect.Effect<string>) {
  using(active)
  forwarded(active)
  // @ts-expect-error no reader
  using()
  // @ts-expect-error forwarding didn't make it optional
  forwarded()
  // @ts-expect-error a theme isn't a list of notes
  using(text)
}

// A comparison in the test, not a Program API. Only zero or one reader is in scope.
type Start =
  | { role: null, make: () => ReturnType<typeof using> }
  | { role: string, make: typeof using }
const fits = (role: string | null, supplied: string[]) => role === null
  ? supplied.length === 0
  : supplied.length === 1 && supplied[0] === role

for (const role of ["book", "source"]) for (const variant of ["direct", "forwarded", "trial", "ignored"]) {
  test(`${role}: ${variant} versus a supplied reader`, () => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const calls: string[] = [], visits: string[] = []
    const local = Effect.sync(() => (visits.push("local"), [{ id: 7, text: "cart.ts" }]))
    const notes = new Map([[7, "cart.ts"]])
    const selected = Effect.sync(() => {
      visits.push("selected")
      return Array.from(notes, ([id, text]) => ({ id, text }))
    })
    const needs: Start = { role, make: variant === "forwarded"
      ? (...args: [Reader]) => { calls.push("needs"); return forwarded(...args) }
      : active => { calls.push("needs"); return using(variant === "ignored" ? local : active) },
    }
    const ready: Start = { role: null, make: () => { calls.push("ready"); return using(local) } }
    // The exact same definition goes to both opens, so any answer based on it alone is identical.
    assert.deepEqual([needs.make.length, ready.make.length], [variant === "forwarded" ? 0 : 1, 0])
    const inspect = (entry: Start) => {
      if (variant === "trial" && entry.role === null) entry.make()
      return entry.role
    }
    const requested = inspect(needs), supplied = inspect(ready)
    const choices = [[], [role], ["typo"], [role, "extra"], [role, role]]
    assert.deepEqual(choices.map(names => fits(requested, names)), [false, true, false, false, false])
    assert.deepEqual(choices.map(names => fits(supplied, names)), [true, false, false, false, false])
    assert.deepEqual(visits, [])
    assert.deepEqual(calls, variant === "trial" ? ["ready"] : [])
    calls.length = 0

    const journal = () => memoryJournal({ fenced: true })
    const a = yield* open(Brief, needs.make(selected), journal())
    const b = yield* open(Brief, ready.make(), journal())
    assert.deepEqual(calls, ["needs", "ready"])
    assert.deepEqual(visits, [])
    const ask = Effect.fnUntraced(function* (job: typeof a, change: string, ids: number[], read: string[]) {
      const input = { change, path: "cart.ts" }
      assert.deepEqual(yield* job.client(change).operations.review(input), { ...input, ids })
      assert.deepEqual(visits.splice(0), read)
    })
    const ignored = variant === "ignored"
    yield* ask(a, "first", [7], [ignored ? "local" : "selected"])
    yield* ask(b, "first", [7], ["local"])
    notes.delete(7)
    yield* ask(a, "first", [7], [])
    yield* ask(b, "first", [7], [])
    yield* ask(b, "next", [7], ["local"])
    yield* ask(a, "next", ignored ? [7] : [], [ignored ? "local" : "selected"])
    assert.deepEqual(calls, ["needs", "ready"])
  })).pipe(Effect.timeout("6 seconds"))))
}
