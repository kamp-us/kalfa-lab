import { Schema } from "effect";
import { Notes } from "../notes/notes.ts";
import { privateSearch } from "./promise.ts";
import { receiver, type Mode } from "./receiver.ts";

export const { Snapshot, reader, receive, readWindow } = receiver(Notes.outputs.active, []);
export type Snapshot = typeof Snapshot.Type;
const Tape = Schema.Struct({
  input: Notes.operations.find.input,
  reply: Notes.operations.find.success,
  before: Snapshot,
  deliveries: Schema.Array(Snapshot),
  after: Snapshot,
});
export type Tape = typeof Tape.Type;

export function observation(value: unknown, mode: Mode) {
  if (!Schema.is(Tape)(value)) return "inconclusive";
  const { input, reply, before, deliveries, after } = value;
  const seen = readWindow(before, deliveries, after, mode);
  if (seen === "inconclusive") return seen;
  return { input, reply, before: before.rows, during: seen, after: after.rows };
}

export function judge(value: unknown, mode: Mode) {
  const result = observation(value, mode);
  if (result === "inconclusive") return result;
  const { input, ...seen } = result;
  return privateSearch({ text: input.text, ...seen });
}
