// Proposed spelling, backed only by the first experiment's local draft.
import { Schema } from "effect"
import { model, State as DraftState, type Client, type Surface } from "../../experiments/notes-save/fixtures/notes/fixture.ts"
export { Sequence } from "../../experiments/notes-save/fixtures/notes/fixture.ts"
export const State = { make: DraftState.make, Struct: DraftState.struct }

export const CommitFailed = Schema.TaggedStruct("CommitFailed", {})
export type ClientOf<D extends Surface> = Client<D, typeof CommitFailed.Type>

type Declaration = Parameters<typeof model>[0]
export const Program = {
  make<const D extends Declaration>(
    name: string,
    spec: D & Record<Exclude<keyof D, keyof Declaration>, never>,
  ) {
    const fields = ["args", "operations", "outputs", "events"]
    for (const key of Reflect.ownKeys(spec)) {
      if (typeof key !== "string" || !fields.includes(key)) {
        throw new TypeError(`Unknown Program field: ${String(key)}`)
      }
    }
    return model({ ...spec, name })
  },
}
