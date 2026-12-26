import { type Effect, Schema } from "effect";
import type * as State from "../State.ts";
import type { DeliveryId, Step } from "../Step.ts";
import type { Fields, Values } from "./declaration.ts";

type Field = Schema.Codec<unknown, unknown>;
export interface Operation {
  readonly input: Field;
  readonly success: Field;
  readonly error: Field;
}
export interface Spec {
  readonly args: Fields;
  readonly operations: Readonly<Record<string, Operation>>;
  readonly events: Fields;
  readonly outputs: Fields;
}

// Candidate host errors, separate from the author's declared error.
export interface UnknownOutcome {
  readonly _tag: "OutcomeUnknown";
  readonly notebook: string;
  readonly id: DeliveryId;
}
export type Trouble = UnknownOutcome | {
  readonly _tag: "NotAccepted" | "ReplyUnreadable" | "RequestConflict";
  readonly id: DeliveryId;
};

type Methods<D extends Spec, OpR, OutR, Failure = never> = {
  readonly operations: {
    readonly [K in keyof D["operations"]]: (
      input: D["operations"][K]["input"]["Type"],
    ) => Effect.Effect<D["operations"][K]["success"]["Type"], D["operations"][K]["error"]["Type"] | Failure, OpR>;
  };
  readonly outputs: { readonly [K in keyof D["outputs"]]: Effect.Effect<D["outputs"][K]["Type"], never, OutR> };
};
export type Client<D extends Spec> = Methods<D, never, never, Trouble>;
export type Handlers<D extends Spec> = Methods<D, State.Any | State.Write | Step, State.Any>;
export interface Env<D extends Spec> {
  readonly args: Values<D["args"]>;
  readonly emit: <K extends keyof D["events"] & string>(name: K, data: D["events"][K]["Type"]) => Effect.Effect<void, never, Step>;
}
export type Setup<D extends Spec, H extends Handlers<D> = Handlers<D>> =
  (env: Env<D>) => Effect.Effect<H, never, State.Location>;
export type Definition<Name extends string, D extends Spec> = D & {
  readonly name: Name;
  readonly implement: <H extends Handlers<D>>(setup: Setup<D, H>) => Setup<D, H>;
};

export function define<const Name extends string, const D extends Spec>(name: Name, spec: D): Definition<Name, D> {
  for (const key of Reflect.ownKeys(spec)) {
    if (typeof key !== "string" || !["args", "operations", "outputs", "events"].includes(key))
      throw new TypeError(`Unknown Program field: ${String(key)}`);
  }
  for (const op of Object.values(spec.operations)) {
    if (![op.input, op.success, op.error].every(Schema.isSchema)) throw new TypeError("invalid operation");
  }
  return { ...spec, name, implement: <H extends Handlers<D>>(setup: Setup<D, H>) => setup };
}

export const strict = { onExcessProperty: "error" } as const;
export const encode = (codec: Field, value: unknown) =>
  Schema.encodeUnknownEffect(Schema.toCodecJson(codec), strict)(value);
export const decode = (codec: Field, value: unknown) =>
  Schema.decodeUnknownEffect(Schema.toCodecJson(codec), strict)(value);
