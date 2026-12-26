// Program v1 whiteboard, not a public Kalfa package.
import { Effect, Schema } from "effect";
import { Policy } from "./policy.ts";
import { Program, Sequence, State, ReadMarkdown, model, type Env } from "./fixture.ts";

const Note = Schema.Struct({ id: Schema.Int, text: Schema.String });
const Text = Schema.Struct({ text: Schema.String });
const Id = Schema.Struct({ id: Schema.Int });
const InvalidNote = Schema.TaggedStruct("InvalidNote", {});
const NotActive = Schema.TaggedStruct("NotActive", Id.fields);
const Rows = Schema.Array(Note);

// model only attaches .implement for this experiment.
export const Notes = model({
  args: { title: Schema.String, source: Schema.String },
  operations: {
    save: { input: Text, success: Note, error: InvalidNote },
    find: { input: Text, success: Rows, error: Schema.Never },
    archive: { input: Id, success: Schema.Void, error: NotActive },
  },
  events: { saved: Note, archived: Id },
  outputs: { active: Rows },
});

const Notebook = State.struct({
  ids: Sequence.make(7),
  notes: State.make(Rows, []),
});

// Setup shared by the standalone Notes demo and the two-pane Desk demo.
// Only the enclosing Program sees the rows cell, never a client.
export const makeNotebook = Effect.fn(
  function* ({ args, emit }: Env<typeof Notes>) {
    const { ids, notes } = yield* Notebook;

    const insert = Effect.fn(function* (text: string) {
      if (!text.trim()) return yield* Effect.fail(InvalidNote.make({}));
      const note = { id: yield* ids.next, text };
      yield* notes.update((all) => [...all, note]);
      return note;
    });

    yield* Program.addInitializer(
      Effect.gen(function* () {
        const lines = yield* ReadMarkdown({ source: args.source });
        for (const text of lines) yield* insert(text);
      }),
    );

    yield* State.struct({ policy: Policy.make("policy.md") });

    const save = Effect.fn(function* ({ text }: typeof Text.Type) {
      const note = yield* insert(text);
      yield* emit("saved", note);
      return note;
    });

    const find = ({ text }: typeof Text.Type) =>
      Effect.map(notes.get, (all) => all.filter((n) => n.text.includes(text)));

    const archive = Effect.fn(function* ({ id }: typeof Id.Type) {
      const all = yield* notes.get;
      if (!all.some((n) => n.id === id)) {
        return yield* Effect.fail(NotActive.make({ id }));
      }
      yield* notes.update((rows) => rows.filter((n) => n.id !== id));
      yield* emit("archived", { id });
    });

    return {
      rows: notes,
      operations: { save, find, archive },
      outputs: { active: notes.get },
    };
  },
);

export const NotesLive = Notes.implement((env) =>
  Effect.map(makeNotebook(env), ({ operations, outputs }) => ({ operations, outputs })),
);
