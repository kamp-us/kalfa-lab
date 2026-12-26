// An ordinary library: the runtime knows only about the underlying state.
import { Effect, Schema } from "effect";
import * as State from "./State.ts";

export const make = (first: number) => Effect.gen(function* () {
  const ids = yield* State.make(Schema.Int, first);
  const next = Effect.gen(function* () {
    const id = yield* ids.get;
    yield* ids.set(id + 1);
    return id;
  });
  return { next };
});
