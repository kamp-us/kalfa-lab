import assert from "node:assert/strict";
import { Effect, Result } from "effect";
import { clientOf, type Host } from "../notes/client.ts";
import { Announce, emit, model, prepare, Read, Sequence, State, Write } from "../notes/fixture.ts";
import { openNotebook } from "../search/exercise.ts";
import { makeSave, spec } from "./notes.ts";
import { checkDraft, checkEvents, inputs } from "./checks.ts";

const Notes = model(spec);
const NotesLive = Notes.implement(Effect.fn(function* ({ emit }) {
  const { ids, notes } = yield* State.struct({
    ids: Sequence.make(7),
    notes: State.make(Notes.outputs.active, []),
  });
  const save = makeSave(ids.next, (note) => notes.update((rows) => [...rows, note]),
    (note) => emit("saved", note));
  return { operations: { save }, outputs: { active: notes.get } };
}));

const exercise = Effect.fn(function* (mode: "original" | "copy" | "wrong") {
  const { handlers } = yield* prepare(NotesLive({ args: {}, emit }));
  const commits: unknown[][] = [];
  let cells: Record<string, unknown> = {};
  const host: Host<never> = {
    read: (job) => Effect.suspend(() => Effect.provideService(job, Read, cells)),
    call: (job) => Effect.gen(function* () {
      const pending = structuredClone(cells);
      const events: unknown[] = [];
      const reply = yield* job.pipe(
        Effect.provideService(Read, pending), Effect.provideService(Write, pending),
        Effect.provideService(Announce, (name, data) => events.push({ _tag: "event", name, data })),
      );
      cells = pending;
      commits.push(events);
      return reply;
    }),
  };
  const client = clientOf(Notes, {
    ...handlers,
    operations: { save: (input) => Effect.map(handlers.operations.save(input), (note) =>
      mode === "original" ? note : mode === "copy" ? { ...note } : { ...note, id: 999 }) },
  }, host);
  if (false) {
    // @ts-expect-error the caller must supply text
    client.operations.save({ id: 7 });
    // @ts-expect-error a caller can't treat the domain error as impossible
    const infallible: Effect.Effect<typeof Notes.events.saved.Type> = client.operations.save({ text: "" });
  }
  const trace = [];
  for (const input of inputs) {
    const result = yield* Effect.result(client.operations.save(input));
    trace.push({ reply: Result.isSuccess(result) ? result.success : result.failure,
      active: yield* client.outputs.active, commits: commits.length });
  }
  checkEvents(commits.flat());
  return trace;
});

const run = Effect.gen(function* () {
  const trace = yield* exercise("original");
  checkDraft(trace);
  console.log("draft", JSON.stringify(trace));
  checkDraft(yield* exercise("copy"));
  const wrong = yield* exercise("wrong");
  assert.deepStrictEqual(wrong, trace.map((step) => ({ ...step,
    reply: "id" in step.reply ? { ...step.reply, id: 999 } : step.reply })));
  assert.throws(() => checkDraft(wrong), assert.AssertionError);
  console.log("draft caller accepted copy, caught wrong reply with identical events and lists");

  // Cross-check the same expectations against the existing, larger tea-backed draft.
  const full = yield* openNotebook("original");
  const observed = [];
  for (const input of inputs) {
    const result = yield* Effect.result(full.me.operations.save(input));
    observed.push({ reply: Result.isSuccess(result) ? result.success : result.failure,
      active: full.snapshot().rows, commits: full.commits.length });
  }
  checkDraft(observed);
  checkEvents(full.commits.flatMap((commit) => commit.events.map((event) => {
    if (!Array.isArray(event)) throw Error("unexpected event");
    return { _tag: "event", name: event[0], data: event[1] };
  })));
  console.log("existing Notes draft and its second reader agree");
});
await Effect.runPromise(Effect.scoped(run));
