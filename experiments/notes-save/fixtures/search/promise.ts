// Author example only. No handlers, private state, test runner or generator.
import { isDeepStrictEqual as same } from "node:util";
import type { Notes } from "../notes/notes.ts";

type Rows = typeof Notes.outputs.active.Type;
export type Search = {
  readonly text: string;
  readonly reply: typeof Notes.operations.find.success.Type;
  readonly before: Rows;
  readonly during: readonly Rows[];
  readonly after: Rows;
};

// One search in a notebook with no other edits. A repeat of the same list is OK.
export function privateSearch({ text, reply, before, during, after }: Search) {
  const expected = before.filter((note) => note.text.includes(text));
  if (!same(reply, expected)) return "wrong reply";
  if (during.some((rows) => !same(rows, before))) return "changed during search";
  if (!same(after, before)) return "changed after search";
  return "pass";
}
