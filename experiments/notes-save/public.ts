import assert from "node:assert/strict";
import { Effect, Stream } from "effect";
import { Journal } from "./dist/index.js";
import { notes, save } from "./product.ts";
import { inputs, visible, savedNotes } from "./checks.ts";

const run = (handler: typeof save, entries: typeof inputs) => Stream.fromIterable(
  entries.map((data) => ({ _tag: "save", data } as const)),
).pipe(notes(handler)(), Stream.runCollect, Effect.provide(Journal.layerMemory), Effect.runPromise);

const observed = await run(save, inputs);
console.log("public stream", JSON.stringify(observed));
assert.deepStrictEqual(observed, visible);
assert.deepStrictEqual(await run(save, [inputs[0], inputs[2]]), observed);
assert.deepStrictEqual(await run(save, [inputs[1]]), []);
console.log("same outputs without blank Save; blank alone produced no output");

for (const mode of ["copy", "wrong"] as const) {
  const returned: unknown[] = [];
  const handler: typeof save = (input) => save(input).pipe(
    Effect.map((note) => mode === "copy" ? { ...note } : { ...note, id: 999 }),
    Effect.tap((note) => Effect.sync(() => { returned.push(note); })),
  );
  assert.deepStrictEqual(await run(handler, inputs), observed);
  assert.deepStrictEqual(returned, mode === "copy" ? savedNotes : savedNotes.map((n) => ({ ...n, id: 999 })));
  console.log(mode, "handler returned", JSON.stringify(returned), "public outputs unchanged");
}
