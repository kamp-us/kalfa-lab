import { Program } from "@kalfa/program"
import { Effect, Schema } from "effect"

// Test only. Neither author receives the target's client or a finished answer.
export type Input =
  | { role: string, from: { actor: string, output: string } }
  | { role: string, from: "local" }
export type Facts = { kind: "found", inputs: readonly Input[] } | { kind: "denied" } | { kind: "missing" }

const Answer = Schema.Union([
  Schema.TaggedStruct("listed", { links: Schema.Array(Schema.String) }),
  Schema.TaggedStruct("denied", {}),
  Schema.TaggedStruct("missing", {}),
])
const spec = { operations: {}, outputs: { current: Answer }, events: {} }
const handlers = (read: Effect.Effect<Facts>) => Effect.succeed({
  operations: {}, outputs: {
    current: Effect.map(read, (facts): typeof Answer.Type => {
      if (facts.kind === "denied") return { _tag: "denied" }
      if (facts.kind === "missing") return { _tag: "missing" }
      const links = facts.inputs.flatMap(({ role, from }) => from === "local"
        ? [] : [`${role} ← @${from.actor}.${from.output}`])
      return { _tag: "listed", links }
    }),
  },
})

// The caller supplies a read already tied to one launch.
export const Deps = Program.make("Deps", { ...spec, args: {} })
export const inspect = (read: Effect.Effect<Facts>) => Deps.implement(() => handlers(read))

// Or the author receives the subject separately from the ability to inspect it.
export const Ref = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("Launch"))
export type Ref = typeof Ref.Type
export const DepsAt = Program.make("Deps", { ...spec, args: { process: Ref } })
export const inspectAt = (read: (target: Ref) => Effect.Effect<Facts>) =>
  DepsAt.implement(({ args }) => handlers(read(args.process)))
