// Same declaration and business logic in both runs. The two hosts supply
// their own state operations. This small adapter is not proposed author syntax.
import { Effect, Schema } from "effect";

const Note = Schema.Struct({ id: Schema.Int, text: Schema.String });
const Text = Schema.Struct({ text: Schema.String });
const InvalidNote = Schema.TaggedStruct("InvalidNote", {});
export const spec = {
  args: {},
  operations: { save: { input: Text, success: Note, error: InvalidNote } },
  events: { saved: Note },
  outputs: { active: Schema.Array(Note) },
};

export function makeSave<R, W, E>(
  next: Effect.Effect<number, never, R>,
  append: (note: typeof Note.Type) => Effect.Effect<void, never, W>,
  saved: (note: typeof Note.Type) => Effect.Effect<void, never, E>,
) {
  return Effect.fn(function* ({ text }: typeof Text.Type) {
    if (!text.trim()) return yield* Effect.fail(InvalidNote.make({}));
    const note = { id: yield* next, text };
    yield* append(note);
    yield* saved(note);
    return note;
  });
}
