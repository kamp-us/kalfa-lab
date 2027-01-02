/** What the author wrote. Start at Node, the union of top-level statements.
 * A handler can span lines. Nothing in this tree requires a Program catalog.
 */
import { Schema } from "effect";
import { Range, Text } from "./Source.ts";

// Starts, including a nested start passed as an argument.
export const ProgramWord = Schema.TaggedUnion({
  program: Text.fields,
  reference: Text.fields,
});
export type ProgramWord = typeof ProgramWord.Type;

const Pair = Schema.Struct({ field: Text, value: Text });
export type Pair = typeof Pair.Type;

export const Value = Schema.TaggedUnion({
  word: Text.fields,
  quoted: Text.fields,
  actor: Text.fields,
  reference: Text.fields,
  step: { range: Range, start: Schema.suspend((): Schema.Codec<UnnamedStart> => UnnamedStart) },
});
export type Value = typeof Value.Type;

const Argument = Schema.Struct({ name: Text, value: Value });
export type Argument = typeof Argument.Type;

export interface UnnamedStart {
  readonly program: ProgramWord;
  readonly args: ReadonlyArray<Argument>;
  readonly bindings?: ReadonlyArray<Pair>;
  readonly range: Range;
}
const UnnamedStart = Schema.Struct({
  program: ProgramWord,
  args: Schema.Array(Argument),
  bindings: Schema.optionalKey(Schema.Array(Pair)),
  range: Range,
});
const Start = Schema.Struct({ ...UnnamedStart.fields, alias: Schema.optionalKey(Text) });
export type Start = typeof Start.Type;

const Arg = Schema.Struct({
  name: Text,
  type: Schema.optionalKey(Schema.Struct({ program: Text, field: Text, range: Range })),
  default: Schema.optionalKey(Schema.Struct({ actor: Text, field: Text, range: Range })),
});
export type Arg = typeof Arg.Type;

// Script expressions. `when` and `target` are pairs: [instance, event or operation].
const offset = Schema.Natural;
const Endpoint = Schema.Tuple([Schema.String, Schema.String]);
export type Endpoint = typeof Endpoint.Type;
const Binding = Schema.Struct({ alias: Schema.String, offset });
export type Binding = typeof Binding.Type;
const binding = Schema.optionalKey(Binding);
const Call = Schema.Struct({ binding, target: Endpoint, offset });
export type Call = typeof Call.Type;

// A field reads $argument, $capture.field, @instance.output or .field.
const field = { name: Schema.String, field: Schema.String, offset };
const absent = Schema.optionalKey(Schema.Never);
const Field = Schema.Union([
  Schema.Struct({ ...field, argument: Schema.Literal(true), alias: absent, outputBinding: absent }),
  Schema.Struct({ ...field, argument: absent, alias: Schema.String, outputBinding: absent }),
  Schema.Struct({ ...field, argument: absent, alias: absent, outputBinding: Schema.optionalKey(Schema.String) }),
]);
export type Field = typeof Field.Type;
const Mapping = Schema.Struct({ binding, fields: Schema.Array(Field) });
export type Mapping = typeof Mapping.Type;

// A route maps fields, then calls an operation or emits an event.
const EventName = Schema.Struct({ name: Schema.String, final: Schema.Boolean, offset });
export type EventName = typeof EventName.Type;
const maps = Schema.Array(Mapping);
const Path = Schema.Struct({ maps, call: Call });
export type Path = typeof Path.Type;
const Emission = Schema.Struct({ maps, emit: EventName });
export type Emission = typeof Emission.Type;
const Route = Schema.Union([Path, Emission]);
export type Route = typeof Route.Type;
const Refusal = Schema.Struct({ errorHandler: offset, tag: Schema.String, failure: Path });
export type Refusal = typeof Refusal.Type;
const handler = {
  when: Endpoint, first: Route, success: Schema.Array(Route),
  refusal: Schema.optionalKey(Refusal), range: Range,
};

// Earlier edge syntax: @checks: changes -> @builder.fix max 2 then -> stopped!
const From = Schema.Struct({ actor: Text, event: Text, range: Range });
export type From = typeof From.Type;
const Send = { actor: Text, input: Text, map: Schema.optionalKey(Schema.Array(Pair)) };
export const Target = Schema.TaggedUnion({
  send: { ...Send, range: Range },
  question: { ...Send, range: Range },
  event: { event: Text, map: Schema.optionalKey(Schema.Array(Pair)), range: Range },
  ending: { event: Text, range: Range },
});
export type Target = typeof Target.Type;
const Cap = Schema.Struct({
  count: Text,
  refill: Schema.optionalKey(From),
  otherwise: Target,
  range: Range,
});
export type Cap = typeof Cap.Type;
const edge = { from: From, to: Target, cap: Schema.optionalKey(Cap), range: Range };
const Input = Schema.Struct({ name: Text, step: Text, input: Text, range: Range });
export type Input = typeof Input.Type;
const Output = Schema.Struct({ name: Text, fields: Schema.Array(Text), range: Range });
export type Output = typeof Output.Type;

/** The root of each statement in Reading.nodes. Each case has one `_tag`. */
export const Node = Schema.TaggedUnion({
  // A script's setup and public interface.
  imports: { room: Text, names: Schema.Array(Text), range: Range },
  requirement: { actor: Text, range: Range },
  args: { items: Schema.Array(Arg), range: Range },
  start: Start.fields,
  forwardEvent: { binding: Schema.String, event: Schema.String, offset, range: Range },
  eventDeclaration: { ...EventName.fields, fields: Schema.Array(Schema.String), range: Range },
  forwardOperation: { name: Schema.String, call: Call, range: Range },
  operation: {
    operation: Schema.String, flags: Schema.Array(Schema.Struct({ flag: Schema.String, offset })),
    offset, first: Path, success: Schema.Array(Path), range: Range,
  },
  // `on @right#asks -> ? -> @right:answer` waits. An ordinary handler calls immediately.
  question: { when: Endpoint, call: Call, offset, range: Range },
  handler,
  inputs: { items: Schema.Array(Input), range: Range },
  outputs: { items: Schema.Array(Output), range: Range },
  edge,
  // Calls, observations and room commands.
  input: { actor: Text, input: Text, args: Schema.Array(Argument), range: Range },
  output: { actor: Text, output: Text, range: Range },
  eventReference: { actor: Text, event: Text, range: Range },
  summon: { start: Start, range: Range },
  post: { text: Schema.String, range: Range },
  word: { action: Schema.Literals(["ps", "exit"]), range: Range },
  control: {
    action: Schema.Literals(["pause", "resume", "stop", "kill"]),
    actor: Text,
    yes: Schema.optionalKey(Text),
    range: Range,
  },
  cancel: { request: Text, range: Range },
  disconnect: { edge: Schema.optionalKey(Schema.TaggedStruct("edge", edge)), range: Range },
  disconnectHandler: { handler: Schema.TaggedStruct("handler", handler), range: Range },
});
export type Node = typeof Node.Type;
export type Handler = typeof Node.cases.handler.Type;
export type Question = typeof Node.cases.question.Type;
export type Operation = typeof Node.cases.operation.Type;
export type ForwardOperation = typeof Node.cases.forwardOperation.Type;
export type ForwardEvent = typeof Node.cases.forwardEvent.Type;
export type EventDeclaration = typeof Node.cases.eventDeclaration.Type;

// Normalization expands a grouped import. All other nodes keep their meaning.
const Import = Schema.TaggedStruct("import", {
  room: Text,
  name: Text,
  group: Range,
  range: Range,
});
const { imports: _imports, ...normalizedCases } = Node.cases;
export const Normalized = Schema.Union([Import, ...Object.values(normalizedCases)]);
export type Normalized = typeof Normalized.Type;
