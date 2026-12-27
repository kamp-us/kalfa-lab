import { Cmd } from "@kampus/tea/effect"
import { Context, Effect, Result, Schema } from "effect"
import type { Announce, Read, Write } from "./context.js"
import type { Construction } from "./initializers.js"
import { decode, encode } from "./execute.js"

// This Lab host supports one repeatable read during creation. Its public input
// and outcome stay in the log even if another initializer later refuses.
const Outcome = Schema.Struct({ _tag: Schema.Literals(["success", "failure"]), value: Schema.Json })
type Outcome = typeof Outcome.Type
export const ToolAnswer = Schema.TaggedStruct("tool_answer", {
  name: Schema.NonEmptyString, input: Schema.Json, outcome: Outcome,
})
type ToolAnswer = typeof ToolAnswer.Type
export class CreationTool extends Context.Service<CreationTool, <R>(
  name: string, input: Schema.Json, read: Effect.Effect<Outcome, never, R>,
) => Effect.Effect<Outcome, never, R>>()("@kalfa/program/CreationTool") {}

const same = Schema.toEquivalence(Schema.Json)

export function make<P, A, E, R>(name: string, spec: {
  readonly parameters: Schema.Codec<P, unknown>
  readonly success: Schema.Codec<A, unknown>
  readonly error: Schema.Codec<E, unknown>
  // Retrying skips execute. Staged writes belong in the initializer itself.
  readonly execute: (input: NoInfer<P>) => Effect.Effect<NoInfer<A>, NoInfer<E>, R> &
    ([Extract<R, Construction | Announce | Read | Write | CreationTool>] extends [never] ? unknown : never)
}) {
  if (!name.length) throw new Error("Missing Tool name")
  return (parameters: P) => Effect.gen(function* () {
    const run = yield* CreationTool
    const input = yield* Effect.orDie(encode(spec.parameters, parameters))
    const outcome = yield* run(name, input, Effect.gen(function* () {
      const checked = yield* Effect.orDie(decode(spec.parameters, input))
      const result = yield* Effect.result(spec.execute(checked))
      if (Result.isFailure(result)) {
        const value = yield* Effect.orDie(encode(spec.error, result.failure))
        return { _tag: "failure", value } as const
      }
      const value = yield* Effect.orDie(encode(spec.success, result.success))
      return { _tag: "success", value } as const
    }))
    // Return the same decoded types whether the answer was saved now or earlier.
    if (outcome._tag === "failure") {
      return yield* Effect.fail(yield* Effect.orDie(decode(spec.error, outcome.value)))
    }
    return yield* Effect.orDie(decode(spec.success, outcome.value))
  })
}

export const withTool = <A, E, R>(create: Effect.Effect<A, E, R>, ctx: unknown) =>
  Effect.gen(function* () {
    const answers = Cmd.answers<ToolAnswer>(ctx)
    if (!answers) throw new Error("Creation needs a logged command")
    const kept = yield* answers.kept(1)
    let used = false
    const result = yield* Effect.provideService(create, CreationTool, (name, input, read) => Effect.gen(function* () {
      if (used) throw new Error("Only one Tool call is supported during creation")
      if (kept !== undefined) {
        if (kept._tag !== "tool_answer" || kept.name !== name || !same(kept.input, input)) {
          throw new Error("Tool input changed during creation")
        }
        // Catching a mismatch in user code must not count as using the answer.
        used = true
        return kept.outcome
      }
      used = true
      const outcome = yield* read
      yield* answers.save({ _tag: "tool_answer", name, input, outcome }, 1)
      return outcome
    }))
    if (kept !== undefined && !used) throw new Error("Saved Tool call missing during creation")
    return result
  })
