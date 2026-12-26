// Separate source run. No private modules in the public build probe.
import assert from "node:assert/strict";
import { Cause, Effect, Option, Stream } from "effect";
import { Journal } from "./src/index.ts";
import { labelled } from "./src/internal/Labelled.test-support.ts";
import { memoryText, openOn } from "./src/internal/journal.ts";
import { notes, save } from "./source.ts";
import { checkEvents, inputs, visible } from "./checks.ts";

const memory = memoryText();
const stream = "journal/notes";
const opened = await Effect.runPromise(openOn(memory, stream, "notes", (call) => call()));
const result = await Stream.fromIterable(inputs.map((data) => ({ _tag: "save", data } as const)))
  .pipe(labelled(notes(save)), Stream.runCollect,
    Effect.provideService(Journal, { open: () => Effect.succeed(opened) }), Effect.runPromise);
const steps = result.map((item) => item._tag === "shown" ? item.value :
  Option.getOrThrow(Cause.findErrorOption(item.cause)));
console.log("source observer", JSON.stringify(steps));
assert.deepStrictEqual(steps, [visible[0], { _tag: "InvalidNote" }, visible[1]]);
assert.equal(new Set(result.map((item) => item.answers)).size, 3);
const rows = await memory.read(JSON.stringify([stream, "log"]), 0);
assert("entries" in rows);
const endings = rows.entries.flatMap((row) => {
  const msg = JSON.parse(row.record).record.msg;
  return msg?._tag === "step_ok" || msg?._tag === "step_err" ? [msg] : [];
});
console.log("journal", JSON.stringify(endings.map((m) => m.value ?? m.error)));
assert.deepStrictEqual(endings.map((m) => m._tag), ["step_ok", "step_err", "step_ok"]);
assert.deepStrictEqual(endings.map((m) => m.cmd.id), result.map((item) => item.answers));
assert.deepStrictEqual(endings.map((m) => m.cmd.message.data), inputs);
assert.deepStrictEqual(endings.map((m) => m.value?.writes ?? m.error), [
  { ids: 8, notes: visible[0].active }, { _tag: "dropped" }, { ids: 9, notes: visible[1].active },
]);
checkEvents(endings.flatMap((m) => m.value?.events ?? []));
