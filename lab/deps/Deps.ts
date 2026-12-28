import { Program } from "@kalfa/program"
import { Effect, Schema } from "effect"

// Test only. The caller supplies a read, not a Program client or a finished answer.
export type Input =
  | { role: string, from: { actor: string, output: string } }
  | { role: string, from: "local" }
export type Facts = { kind: "found", inputs: readonly Input[] } | { kind: "denied" } | { kind: "missing" }

const Answer = Schema.Union([
  Schema.TaggedStruct("listed", { links: Schema.Array(Schema.String) }),
  Schema.TaggedStruct("denied", {}),
  Schema.TaggedStruct("missing", {}),
])
export const Deps = Program.make("Deps", {
  args: {}, operations: {}, outputs: { current: Answer }, events: {},
})

export const inspect = (read: Effect.Effect<Facts>) => Deps.implement(() => Effect.succeed({
  operations: {}, outputs: {
    current: Effect.map(read, (facts): typeof Answer.Type => {
      if (facts.kind === "denied") return { _tag: "denied" }
      if (facts.kind === "missing") return { _tag: "missing" }
      const links = facts.inputs.flatMap(({ role, from }) => from === "local"
        ? [] : [`${role} ← @${from.actor}.${from.output}`])
      return { _tag: "listed", links }
    }),
  },
}))
