// Proposed spelling, backed only by the first experiment's local draft.
import { Schema } from "effect"
import { model, type Client, type Surface } from "../../experiments/notes-save/fixtures/notes/fixture.ts"
export { Sequence, State } from "../../experiments/notes-save/fixtures/notes/fixture.ts"

export const CommitFailed = Schema.TaggedStruct("CommitFailed", {})
export type ClientOf<D extends Surface> = Client<D, typeof CommitFailed.Type>

type Declaration = Parameters<typeof model>[0]
export const Program = {
  define<const D extends Declaration>(name: string, spec: D) {
    return model({ ...spec, name })
  },
}
