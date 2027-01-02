import { Schema } from "effect";

/** A range belongs to one revision. Offsets count UTF-16 units, end excluded. */
const SourceHandle = Schema.Struct({
  path: Schema.String,
  revision: Schema.optionalKey(Schema.String),
});
export type SourceHandle = typeof SourceHandle.Type;

export const Range = Schema.Struct({
  start: Schema.Natural,
  end: Schema.Natural,
  source: Schema.optionalKey(SourceHandle),
});
export type Range = typeof Range.Type;

/** Raw preserves quotes and whitespace. Text is the value after scanning. */
export const Token = Schema.Struct({
  kind: Schema.Literals(["gap", "break", "comment", "post", "word", "quoted", "sign", "operator"]),
  range: Range,
  raw: Schema.String,
  text: Schema.String,
});
export type Token = typeof Token.Type;

export const Text = Schema.Struct({ text: Schema.String, range: Range });
export type Text = typeof Text.Type;
