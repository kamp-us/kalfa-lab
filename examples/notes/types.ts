import { Effect } from "effect"
import { Notes, NotesLive, type Notebook } from "./Notes.ts"
import { saveMilk } from "./caller.ts"
import { Program } from "./lab.ts"

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends
  (<T>() => T extends B ? 1 : 2) ? true : false
type Expect<T extends true> = T

type Save = Effect.Success<ReturnType<typeof NotesLive>>["operations"]["save"]
type Call = ReturnType<typeof saveMilk>
// Public declaration fields, independent of what any one example supplies.
type Declaration = Parameters<typeof Program.make>[1]
type Contract = [
  Expect<Equal<keyof Declaration, "args" | "operations" | "outputs" | "events">>,
  Expect<Equal<Parameters<Save>[0], { readonly text: string }>>,
  Expect<Equal<Effect.Error<ReturnType<Save>>, { readonly _tag: "InvalidNote" }>>,
  Expect<Equal<Effect.Success<Call>, number>>,
  Expect<Equal<Effect.Error<Call>["_tag"], "InvalidNote" | "CommitFailed">>,
  Expect<Equal<Effect.Services<Call>, never>>,
]

// Checked by tsc only. Each mistake must remain an error.
function reject(notes: Notebook, { emit }: Parameters<typeof NotesLive>[0]) {
  const { args, operations, events, outputs } = Notes
  const spec = { args, operations, events, outputs }
  Program.make("AnotherNotebook", spec)
  const withNeeds = { ...spec, needs: [] }
  // @ts-expect-error a fifth field must not slip in through a variable
  Program.make("AnotherNotebook", withNeeds)
  // @ts-expect-error Save requires text, not an ID
  notes.operations.save({ id: 7 })
  // @ts-expect-error private state is not an output
  notes.outputs.ids
  // @ts-expect-error the handler must exist
  Notes.implement(() => Effect.succeed({ operations: {}, outputs: { active: Effect.succeed([]) } }))
  // @ts-expect-error a note needs its ID
  emit("saved", { text: "milk" })
  // @ts-expect-error Save must return a note
  Notes.implement(() => Effect.succeed({ operations: { save: () => Effect.void }, outputs: { active: Effect.succeed([]) } }))
  // @ts-expect-error a host failure is possible too
  const narrow: Effect.Effect<number, { _tag: "InvalidNote" }> = saveMilk(notes)
}
