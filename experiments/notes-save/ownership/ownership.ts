import assert from "node:assert/strict";
import { Effect, Result, Stream } from "effect";
import { Journal } from "./src/index.ts";
import { memoryText, openOn } from "./src/internal/journal.ts";
import { checkEvents, inputs, savedNotes, visible } from "./checks.ts";
import { connect } from "./bridge.ts";

const [signal, list] = process.argv.slice(2);
assert(signal === "output" || signal === "step");
assert(list === "active" || list === "none");
const missing = signal === "output" && list === "none";
const expected = [savedNotes[0], { _tag: "InvalidNote" }, savedNotes[1]];
const checkReplies = (answers: unknown) => assert.deepStrictEqual(answers, expected);

const trial = Effect.fn(function* (mode: "reverse" | "copy" | "swapped") {
  const memory = memoryText();
  const stream = "journal/notes";
  const opened = yield* openOn(memory, stream, "notes", (call) => call());
  const host = connect(signal);
  const ada = host.client();
  const ben = host.client();
  const calls = [ada.save(inputs[0]), ben.save(inputs[1]), ben.save(inputs[2])];
  const done = Effect.all(calls.map((call) => call.done));
  const steps = yield* Stream.fromIterable(host.deliveries).pipe(
    host.settle, Stream.runCollect,
    Effect.provideService(Journal, { open: () => Effect.succeed(opened) }),
  );
  steps.forEach(host.observe);

  // Check the receiver before releasing anything. The list alone cannot prove ownership.
  const log = yield* Effect.promise(() => memory.read(JSON.stringify([stream, "log"]), 0));
  assert("entries" in log);
  const endings = log.entries.map((entry) => JSON.parse(entry.record).record.msg)
    .filter((msg) => msg?._tag === "step_ok" || msg?._tag === "step_err");
  const ids = calls.map((call) => call.id);
  assert.equal(new Set(ids).size, 3);
  assert.deepStrictEqual(endings.map((msg) => msg.cmd.id), ids);
  assert.deepStrictEqual(endings.map((msg) => msg.cmd.message.data), inputs);
  assert.deepStrictEqual(endings.map((msg) => msg._tag), ["step_ok", "step_err", "step_ok"]);
  assert.deepStrictEqual(endings.map((msg) => msg.value?.writes ?? msg.error), [
    { ids: 8, notes: visible[0].active }, { _tag: "dropped" }, { ids: 9, notes: visible[1].active },
  ]);
  checkEvents(endings.flatMap((msg) => msg.value?.events ?? []));
  const lists = steps.flatMap((step) => step._tag === "shown" ? [step.value] : []);
  assert.deepStrictEqual(lists, list === "active" ? visible : []);
  assert.deepStrictEqual(yield* done, [false, false, false]);

  const held = host.held;
  if (missing) {
    assert.deepStrictEqual(held, [{ id: ids[1], kind: "failure", error: expected[1] }]);
    assert.equal(yield* host.release(held[0]), true);
    assert.deepStrictEqual(yield* done, [false, true, false]);
    assert.deepStrictEqual(yield* Effect.flip(calls[1].reply), { _tag: "InvalidNote" });
    console.log("GAP: two commits and two saved events, but only the blank Save has a reply");
    return;
  }
  assert.deepStrictEqual(held.map((reply) => reply.id), ids);
  for (const i of [2, 1, 0]) {
    const reply = held[i];
    // Exchange values, not addresses. Keep the refusal in the middle.
    const delivered = mode === "swapped" ? { ...held[2 - i], id: reply.id } :
      mode === "copy" ? structuredClone(reply) : reply;
    assert.equal(yield* host.release(delivered), true);
    assert.deepStrictEqual(yield* done, calls.map((_, j) => j >= i));
  }
  const results = yield* Effect.forEach(calls, (call) => Effect.result(call.reply));
  const answers = results.map((r) => Result.isSuccess(r) ? r.success : r.failure);
  if (mode === "swapped") {
    assert.deepStrictEqual(answers, [...expected].reverse());
    assert.throws(() => checkReplies(answers), assert.AssertionError);
  } else checkReplies(answers);
  console.log(signal, list, mode, mode === "swapped" ? "caught" : "passed", JSON.stringify(answers));
});

for (const mode of ["reverse", "copy", "swapped"] as const) {
  await Effect.runPromise(Effect.scoped(trial(mode)).pipe(Effect.timeout("5 seconds")));
  if (missing) break;
}
