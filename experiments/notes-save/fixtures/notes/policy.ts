// A library owns this field and the check. It does not know about Notes.
import { Context, Effect, Schema } from "effect";
import { Program, ReadMarkdown, State } from "./fixture.ts";

export class Rules extends Context.Service<
  Rules,
  {
    accepts: (lines: readonly string[]) => boolean;
  }
>()("library/Rules") {}
const PolicyRejected = Schema.TaggedStruct("PolicyRejected", { source: Schema.String });
export const Policy = {
  make: (source: string) =>
    Effect.gen(function* () {
      const accepted = yield* State.make(Schema.Boolean, false);
      yield* Program.addInitializer(
        Effect.gen(function* () {
          const lines = yield* ReadMarkdown({ source });
          const rules = yield* Rules;
          if (!rules.accepts(lines)) return yield* Effect.fail(PolicyRejected.make({ source }));
          yield* accepted.update(() => true);
        }),
      );
      return accepted.get;
    }),
};
