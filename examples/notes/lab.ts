// Proposed spelling, backed only by the first experiment's local draft.
import { Schema } from "effect"
import { model, State as DraftState } from "../../experiments/notes-save/fixtures/notes/fixture.ts"
import type * as Draft from "../../experiments/notes-save/fixtures/notes/fixture.ts"
export { Sequence } from "../../experiments/notes-save/fixtures/notes/fixture.ts"
export const State = { make: DraftState.make, Struct: DraftState.struct }

export const CommitFailed = Schema.TaggedStruct("CommitFailed", {})

export declare namespace Program {
  type Client<D extends Draft.Surface> = Draft.Client<D, typeof CommitFailed.Type>
  type Handlers<D extends Draft.Surface> = Draft.Handlers<D>
}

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
