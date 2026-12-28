import type { Program } from "@kalfa/program"
import { Option, Predicate, Schema } from "effect"

type Tag<E> = E extends { _tag: infer T extends string } ? T : never

export const unchanged = <K extends string>(output: K) => ({ output })
export const noEvent = <K extends string>(event: K) => ({ event })

type Check<D extends Program.Declaration> =
  | { output: keyof D["outputs"] & string }
  | { event: keyof D["events"] & string }

export function onFailure<D extends Program.Declaration, K extends keyof D["operations"] & string>(
  program: D,
  operation: K,
  failure: Tag<D["operations"][K]["error"]["Type"]>,
  ...checks: [Check<D>, ...Check<D>[]]
): Law<K> {
  return {
    program, operation, failure,
    outputs: checks.flatMap(c => "output" in c ? [c.output] : []),
    events: checks.flatMap(c => "event" in c ? [c.event] : []),
  } as const
}

export type Law<K extends string = string> = {
  readonly program: Program.Declaration
  readonly operation: K
  readonly failure: string
  readonly outputs: readonly string[]
  readonly events: readonly string[]
}

export function inspect<K extends string>({ program, operation, failure, outputs, events }: Law<K>) {
  return { operation, input: program.operations[operation]!.input, failure,
    outputs: [...outputs], events: [...events] }
}

export function judge(law: Law, observation: unknown): "pass" | "fail" | "skip" | "inconclusive" {
  const { program, operation, failure, outputs, events } = law
  const op = program.operations[operation]!
  if (!Predicate.isObject(observation) || observation.operation !== operation ||
      Option.isNone(Schema.decodeUnknownOption(op.input)(observation.input))) return "inconclusive"

  const { outcome, before, after, events: recorded } = observation
  if (!Predicate.isObject(outcome)) return "inconclusive"
  if (outcome.kind === "success") {
    return Option.isSome(Schema.decodeUnknownOption(op.success)(outcome.value)) ? "skip" : "inconclusive"
  }
  if (outcome.kind !== "failure" || !Predicate.isObject(outcome.error) || outcome.error._tag !== failure ||
      Option.isNone(Schema.decodeUnknownOption(op.error)(outcome.error))) return "inconclusive"
  if (!Predicate.isObject(before) || !Predicate.isObject(after) || !Array.isArray(recorded)) return "inconclusive"

  // A violation counts only once the entire observation is readable.
  let violated = false
  for (const key of outputs) {
    const schema = program.outputs[key]!
    const decode = Schema.decodeUnknownOption(schema)
    const left = decode(before[key])
    const right = decode(after[key])
    if (Option.isNone(left) || Option.isNone(right)) return "inconclusive"
    if (!Schema.toEquivalence(schema)(left.value, right.value)) violated = true
  }
  for (const event of recorded) {
    if (!Predicate.isObject(event) || typeof event.name !== "string" ||
        !Object.hasOwn(program.events, event.name)) return "inconclusive"
    const schema = program.events[event.name]!
    if (Option.isNone(Schema.decodeUnknownOption(schema)(event.data))) return "inconclusive"
    if (events.includes(event.name)) violated = true
  }
  return violated ? "fail" : "pass"
}
