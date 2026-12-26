import { Effect, Result, Schema } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import { open } from "@kalfa/program/lab"
import { Notes, NotesLive } from "../../examples/notes/Notes.ts"
import type { Call, History } from "./cases.ts"
import type { Version } from "./controls.ts"
import type { Observation } from "./rules.ts"

const save = Notes.operations.save
export const valid = Schema.is(Schema.Struct({
  call: Schema.Tuple([Schema.NonEmptyString, Schema.String]),
  reply: Schema.Union([
    save.success, save.error,
    Schema.TaggedStruct("RequestConflict", { id: Schema.String }),
  ]),
  active: Notes.outputs.active,
}))

export async function observe(history: History, version: Version) {
  const journal = memoryJournal({ fenced: true })
  const rows: Observation[] = []
  const session = (calls: readonly Call[]) => Effect.scoped(Effect.gen(function* () {
    const host = yield* open(Notes, NotesLive, journal)
    const reader = host.client()
    const route = version(host.client)
    for (const call of calls) {
      const [id, text] = call
      const result = yield* Effect.result(route(id).operations.save({ text }))
      const reply = Result.isSuccess(result) ? result.success : result.failure
      const active = yield* reader.outputs.active
      rows.push(structuredClone({ call, reply, active }))
    }
  }))
  await Effect.runPromise(Effect.andThen(session(history.slice(0, 2)), session([history[2]])).pipe(
    Effect.timeout("5 seconds"),
  ))
  return rows
}
