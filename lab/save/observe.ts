import { Effect, Result, Schema } from "effect"
import { memoryJournal } from "@kampus/tea/mem"
import { open } from "@kalfa/program/lab"
import { Notes, NotesLive } from "../../examples/notes/Notes.ts"
import type { Call, History } from "./cases.ts"
import type { Version } from "./controls.ts"

const save = Notes.operations.save
const fields = {
  call: Schema.Tuple([Schema.NonEmptyString, Schema.String]),
  active: Notes.outputs.active,
}
const failure = Schema.Union([save.error, Schema.TaggedStruct("RequestConflict", { id: Schema.String })])
export const valid = Schema.is(Schema.Union([
  Schema.Struct({ ...fields, outcome: Schema.Literal("Success"), reply: save.success }),
  Schema.Struct({ ...fields, outcome: Schema.Literal("Failure"), reply: failure }),
]))

// Keep the actual result tag. Inferring it from the payload hides wrong-channel replies.
export function capture(call: Call, result: Result.Result<unknown, unknown>, active: unknown) {
  const reply = Result.isSuccess(result) ? result.success : result.failure
  return structuredClone({ call, outcome: result._tag, reply, active })
}

export async function observe(history: History, version: Version) {
  const journal = memoryJournal({ fenced: true })
  const rows: ReturnType<typeof capture>[] = []
  const session = (calls: readonly Call[]) => Effect.scoped(Effect.gen(function* () {
    const host = yield* open(Notes, NotesLive, journal)
    const reader = host.client()
    const route = version(host.client)
    for (const call of calls) {
      const [id, text] = call
      const result = yield* Effect.result(route(id).operations.save({ text }))
      rows.push(capture(call, result, yield* reader.outputs.active))
    }
  }))
  await Effect.runPromise(Effect.andThen(session(history.slice(0, 2)), session([history[2]])).pipe(
    Effect.timeout("5 seconds"),
  ))
  return rows
}
