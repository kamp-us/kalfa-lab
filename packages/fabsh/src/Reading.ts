import { Schema } from "effect";
import { Node, Normalized } from "./AST.ts";
import { Range, Token } from "./Source.ts";

export type Entry = "prompt" | "exec" | "script";

const Expectation = {
  expected: Schema.optionalKey(Schema.String),
  actor: Schema.optionalKey(Schema.String),
  room: Schema.optionalKey(Schema.String),
};

export const Fault = Schema.Struct({
  code: Schema.String,
  explanation: Schema.String,
  range: Range,
  related: Schema.Array(Range),
  hint: Schema.optionalKey(Schema.String),
  ...Expectation,
});
export type Fault = typeof Fault.Type;

/** A draft may have both usable nodes and faults. Never run its good prefix. */
export const Reading = Schema.Struct({
  source: Schema.String,
  tokens: Schema.Array(Token),
  nodes: Schema.Array(Node),
  normalized: Schema.Array(Normalized),
  faults: Schema.Array(Fault),
});
export type Reading = typeof Reading.Type;

const Hint = Schema.Struct({
  range: Range,
  refusal: Schema.optionalKey(Fault),
  ...Expectation,
});
export type Hint = typeof Hint.Type;
