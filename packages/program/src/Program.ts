import { type Effect, Schema } from "effect"
import type { Announce, Location, Read, Write } from "./internal/context.js"
import type { Construction } from "./internal/initializers.js"
export { addInitializer, type Registration } from "./internal/initializers.js"

type Field = Schema.Codec<unknown, unknown>
type Fields = Readonly<Record<string, Field>>
export interface Declaration {
  readonly args: Fields
  readonly operations: Readonly<Record<string, {
    readonly input: Field
    readonly success: Field
    readonly error: Field
  }>>
  readonly outputs: Fields
  readonly events: Fields
}

// A caller can lose contact with storage. A Program handler cannot return that as its own error.
export type OutcomeUnknown = {
  readonly _tag: "OutcomeUnknown"
  readonly notebook: string
  readonly id: string
}
export type HostFailure = OutcomeUnknown | {
  readonly _tag: "NotAccepted" | "RequestConflict" | "ReplyUnreadable"
  readonly id: string
}

type Methods<D extends Declaration, Call, View, Failure = never> = {
  readonly operations: {
    readonly [K in keyof D["operations"]]: (input: D["operations"][K]["input"]["Type"]) =>
      Effect.Effect<D["operations"][K]["success"]["Type"], D["operations"][K]["error"]["Type"] | Failure, Call>
  }
  readonly outputs: { readonly [K in keyof D["outputs"]]: Effect.Effect<D["outputs"][K]["Type"], never, View> }
}
export type Client<D extends Declaration> = Methods<D, never, never, HostFailure>
export type Handlers<D extends Declaration> = Methods<D, Read | Write | Announce, Read>
export type Setup<D extends Declaration, H extends Handlers<D> = Handlers<D>, T extends Construction = Location> = (env: {
  readonly args: { readonly [K in keyof D["args"]]: D["args"][K]["Type"] }
  readonly emit: <K extends keyof D["events"] & string>(name: K, data: D["events"][K]["Type"]) => Effect.Effect<void, never, Announce>
}) => Effect.Effect<H, never, T>

export type Definition<Name extends string, D extends Declaration> = D & {
  readonly name: Name
  readonly implement: <H extends Handlers<D>, T extends Construction>(setup: Setup<D, H, T>) => Setup<D, H, T>
}

export function make<const Name extends string, const D extends Declaration>(
  name: Name, spec: D & Record<Exclude<keyof D, keyof Declaration>, never>,
): Definition<Name, D> {
  for (const key of Reflect.ownKeys(spec)) {
    if (typeof key !== "string" || !["args", "operations", "outputs", "events"].includes(key)) {
      throw new TypeError(`Unknown Program field: ${String(key)}`)
    }
  }
  for (const op of Object.values(spec.operations)) {
    if (![op.input, op.success, op.error].every(Schema.isSchema)) throw new TypeError("Invalid operation")
  }
  for (const fields of [spec.args, spec.outputs, spec.events]) {
    if (!Object.values(fields).every(Schema.isSchema)) throw new TypeError("Invalid schema")
  }
  return { ...spec, name, implement: setup => setup }
}
