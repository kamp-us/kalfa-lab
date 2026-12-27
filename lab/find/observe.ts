import assert from "node:assert/strict"
import { Deferred, Effect, Fiber } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import { open } from "@kalfa/program/lab"
import { Notes, NotesLive } from "../../examples/notes/find/Notes.ts"
import type { Delivery, Rows, Stage } from "./challenge.ts"

export type Trial = { text: string; archive: 7 | 8 }
export type Version = { deliver: Delivery; answer?: (matches: Rows) => Rows }

// The receiver numbers every delivery, including unchanged values. A window ends
// with the receiver's own snapshot, independent of what the recorder retained.
function reader(initial: Rows) {
  let current = { sequence: 0, rows: initial }
  function receive(rows: Rows) {
    current = { sequence: current.sequence + 1, rows: structuredClone(rows) }
    return current
  }
  return (call: Stage, messages: readonly Rows[]) => ({ call, deliveries: messages.map(receive), end: current })
}

export function observe(trial: Trial, version: Version, search: boolean) {
  return Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* open(Notes, NotesLive, memoryJournal({ fenced: true }))
    const editor = host.client().operations
    const me = host.client().operations
    const other = host.client().outputs.active
    yield* editor.save({ text: "cart" })
    yield* editor.save({ text: "login" })
    const start = yield* other
    const receive = reader(start)

    // Hold delivery locally, AFTER the actual Find call. Don't block the writer.
    const release = yield* Deferred.make<void>()
    const matches = search ? yield* me.find({ text: trial.text }) : undefined
    const pending = yield* Effect.forkChild(Effect.gen(function* () {
      yield* Deferred.await(release)
      return matches && version.answer ? version.answer(matches) : matches
    }), { startImmediately: true })
    const mark = Effect.fn(function* (stage: Stage) {
      return receive(stage, version.deliver(stage, yield* other, matches))
    })
    const held = yield* mark("held")
    const id = trial.archive
    yield* editor.archive({ id })
    const archived = yield* mark("archived")
    assert.equal(pending.pollUnsafe(), undefined, "caller already got the reply")
    yield* Deferred.succeed(release, undefined)
    const reply = yield* Fiber.join(pending)
    const released = yield* mark("released")
    assert.deepEqual(yield* Effect.flip(editor.archive({ id })), { _tag: "NotActive", id })
    const refused = yield* mark("refused")
    assert.deepEqual(yield* editor.save({ text: "login" }), { id: 9, text: "login" })
    const saved = yield* mark("saved")
    return { trial, start, windows: [held, archived, released, refused, saved], reply }
  })).pipe(Effect.timeout("5 seconds")))
}
