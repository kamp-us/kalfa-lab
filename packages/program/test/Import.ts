import { Context, Effect, Schema } from "effect"
import { Program, Sequence, State } from "@kalfa/program"
import { Notes } from "./Notes.ts"

export class Markdown extends Context.Service<Markdown, (path: string) => string[]>()("Markdown") {}
export class Rules extends Context.Service<Rules, (lines: string[]) => boolean>()("Rules") {}
const read = (path: string) => Effect.map(Markdown, load => load(path))

// A library registers its own check. Notes doesn't have to call it at startup.
const Policy = Effect.fn(function* (path: string) {
  const accepted = yield* State.make(Schema.Boolean, false)
  yield* Program.addInitializer(Effect.gen(function* () {
    const allows = yield* Rules
    if (!allows(yield* read(path))) return yield* Effect.fail({ _tag: "PolicyRejected" } as const)
    yield* accepted.set(true)
  }))
  return accepted.get
})

const { input: Text, error: InvalidNote } = Notes.operations.save
export const ImportNotes = Notes.implement(Effect.fn(function* ({ emit }) {
  const { ids, notes } = yield* State.Struct({
    ids: Sequence.make(7),
    notes: State.make(Notes.outputs.active, []),
  })

  const insert = Effect.fn(function* (text: string) {
    if (!text.trim()) return yield* Effect.fail(InvalidNote.make({}))
    const note = { id: yield* ids.next, text }
    yield* notes.update(all => [...all, note])
    return note
  })

  yield* Program.addInitializer(Effect.gen(function* () {
    for (const text of yield* read("notes.md")) yield* insert(text)
  }))
  yield* State.Struct({ policy: Policy("policy.md") })

  const save = Effect.fn(function* ({ text }: typeof Text.Type) {
    const note = yield* insert(text)
    yield* emit("saved", note)
    return note
  })
  return { operations: { save }, outputs: { active: notes.get } }
}))
