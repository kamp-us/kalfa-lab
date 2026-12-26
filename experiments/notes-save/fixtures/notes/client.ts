// Local fixture, no network. Only declared names become client methods.
import { Effect, Schema } from "effect";
import type { Client, Handlers, Surface, Read, Write, Announce } from "./fixture.ts";

export type Host<F> = {
  call: <A, E>(job: Effect.Effect<A, E, Read | Write | Announce>) => Effect.Effect<A, E | F>;
  read: <A>(job: Effect.Effect<A, never, Read>) => Effect.Effect<A>;
};

// Object.keys forgets the connection between a field and its own value type.
function fields<T extends object>(
  names: object,
  make: <K extends keyof T & string>(key: K) => T[K],
): T {
  const keys = Object.keys(names) as Array<keyof T & string>;
  return Object.fromEntries(keys.map((k) => [k, make(k)])) as T;
}

function checked<S extends Schema.Top>(schema: S, value: S["Type"]): S["Type"] {
  if (!Schema.is(schema)(value)) throw Error("Value outside declaration");
  return value;
}

export function clientOf<D extends Surface, F>(
  declaration: D,
  handlers: Handlers<NoInfer<D>>,
  host: Host<F>,
): Client<D, F> {
  return {
    operations: fields<Client<D, F>["operations"]>(declaration.operations, (key) => {
      const op = declaration.operations[key];
      return (input) =>
        Effect.suspend(() => {
          const job = handlers.operations[key](checked(op.input, input));
          // Check the reply before the host commits writes or emits events.
          return host.call(
            job.pipe(
              Effect.map((value) => checked(op.success, value)),
              Effect.mapError((error) => checked(op.error, error)),
            ),
          );
        });
    }),
    outputs: fields<Client<D, F>["outputs"]>(declaration.outputs, (key) =>
      Effect.suspend(() =>
        Effect.map(host.read(handlers.outputs[key]), (value) =>
          checked(declaration.outputs[key], value),
        ),
      ),
    ),
  };
}
