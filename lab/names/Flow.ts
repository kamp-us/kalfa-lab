import { Effect, Schema } from "effect"
import { Program, State } from "@kalfa/program"

const Actor = Schema.Literals(["ada", "noor", "scout"])
const Name = Schema.Literals(["notes", "other"])
const Bind = Schema.Struct({ name: Name, notebook: Schema.NonEmptyString })
const Prepare = Schema.Struct({ id: Schema.NonEmptyString, actor: Actor, name: Name, text: Schema.String })
const Destination = Schema.NullOr(Bind.fields.notebook)
const Preparation = Schema.Struct({ ...Prepare.fields, notebook: Destination })

export type Actor = typeof Actor.Type
export type Name = typeof Name.Type
export type Preparation = typeof Preparation.Type

export const Flow = Program.make("Flow", {
  args: {},
  operations: {
    bind: { input: Bind, success: Schema.Literal(true), error: Schema.Never },
    prepare: { input: Prepare, success: Preparation, error: Schema.Never },
  },
  outputs: {},
  events: {},
})

export const FlowLive = Flow.implement(Effect.fn(function* () {
  const bindings = yield* State.Struct({
    notes: State.make(Destination, null),
    other: State.make(Destination, null),
  })

  const bind = Effect.fn(function* ({ name, notebook }: typeof Bind.Type) {
    yield* bindings[name].set(notebook)
    return true as const
  })

  const prepare = Effect.fn(function* (input: typeof Prepare.Type) {
    return { ...input, notebook: yield* bindings[input.name].get }
  })

  return { operations: { bind, prepare }, outputs: {} }
}))
