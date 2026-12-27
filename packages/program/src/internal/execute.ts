import { Effect, Result, Schema } from "effect"
import type { Declaration, Handlers } from "../Program.js"
import { Announce, Read, Write } from "./context.js"
import type { Command, Commit } from "./machine.js"

const strict = { onExcessProperty: "error" } as const
type Field = Schema.Codec<unknown, unknown>
export const encode = (schema: Field, data: unknown) =>
  Schema.encodeUnknownEffect(Schema.toCodecJson(schema), strict)(data).pipe(Effect.map(value => structuredClone(value)))
export const decode = <A>(schema: Schema.Codec<A, unknown>, data: Schema.Json) =>
  Schema.decodeUnknownEffect(Schema.toCodecJson(schema), strict)(structuredClone(data))

// Only a checked success returns the staged changes. A declared refusal carries just its answer.
export function execute(program: Declaration, handlers: Handlers<Declaration>) {
  return (cmd: Command) => Effect.gen(function* () {
    const { operation, cells } = cmd
    const op = program.operations[operation]
    const handler = handlers.operations[operation]
    if (!op || !handler || !cells) throw new Error(`Cannot run ${operation}`)
    const input = yield* Effect.orDie(decode(op.input, cmd.input))
    const writes: Record<string, Schema.Json> = {}
    const events: Array<Commit["events"][number]> = []
    const result = yield* handler(input).pipe(
      Effect.provideService(Read, key => Object.hasOwn(writes, key) ? writes[key] : cells[key]),
      Effect.provideService(Write, (key, value) => { writes[key] = value }),
      Effect.provideService(Announce, (name, value) => {
        const schema = program.events[name]
        if (!schema) throw new Error(`Undeclared event: ${name}`)
        const data = Schema.encodeUnknownSync(Schema.toCodecJson(schema), strict)(value)
        events.push({ _tag: "event", name, data: structuredClone(data) })
      }),
      Effect.result,
    )
    if (Result.isFailure(result)) {
      const reply = yield* Effect.orDie(encode(op.error, result.failure))
      return yield* Effect.fail({ _tag: "declined", reply } as const)
    }
    const reply = yield* Effect.orDie(encode(op.success, result.success))
    return { writes, events, reply }
  })
}
