// For the internal observer only, run the same file against src/index.ts.
import { Program, State } from "./dist/index.js";
import { Effect, Result, Schema } from "effect";
import { makeSave, spec } from "./notes.ts";

const declaration = Program.make("notes", {
  args: spec.args,
  inputs: { save: spec.operations.save.input.annotate({ actions: [] }) },
  events: spec.events,
  outputs: spec.outputs,
  startup: { actions: [] },
  needs: [],
});
const ids = State.make("ids", { schema: Schema.Int, defaultValue: () => 7 });
const rows = State.make("notes", { schema: spec.outputs.active, defaultValue: () => [] });
const next = Effect.gen(function* () {
  const id = yield* ids;
  yield* ids.set(id + 1);
  return id;
});
const save = makeSave(next, (note) => rows.update((all) => [...all, note]),
  (note) => Program.emit(declaration, "saved", note));
const outputs = () => Effect.map(rows, (active) => ({ active }));

function unsupported() {
  // @ts-expect-error GAP-1: the proposed operations map is not a declaration here
  Program.make("notes", spec);
  // Check inference independently of whether a void handler accepts this function.
  // @ts-expect-error the shared Save actually returns a note, not a string
  const wrong: Effect.Success<ReturnType<typeof save>> = "oops";
  // @ts-expect-error the shared Save actually fails with InvalidNote
  const wrongError: Effect.Error<ReturnType<typeof save>> = "oops";
}

export const notes = (handler: typeof save) => {
  const implementation = Program.implement(declaration, {
    inputs: { save: handler },
    outputs,
  });
  return Result.getOrThrow(Program.bind({ declaration, implementation }));
};
export { save };
