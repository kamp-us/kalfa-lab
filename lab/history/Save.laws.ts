import { isDeepStrictEqual } from "node:util"
import { Schema } from "effect"
import { Notes } from "../../examples/notes/whole/Notes.ts"

// One complete successful Save at a time, keyed by the caller's opaque request ID.
const save = Notes.operations.save
const Receipt = Schema.Struct({ id: Schema.NonEmptyString, operation: Schema.Literal("save"),
  input: save.input, reply: save.success })
const Observed = Schema.Struct({ id: Schema.NonEmptyString, operation: Schema.NonEmptyString,
  input: Schema.Json, reply: Schema.Json,
  events: Schema.Array(Schema.Struct({ name: Schema.NonEmptyString, data: Schema.Json })) })
type Check = (receipt: typeof Receipt.Type, call: typeof Observed.Type) => boolean

// Compare all recorded fields, not just the ones declared in the schema.
export const matchesRequest: Check = (receipt, call) =>
  call.operation === receipt.operation && Schema.is(save.input)(call.input) &&
  isDeepStrictEqual(receipt.input, call.input)
export const matchesReceipt: Check = (receipt, call) =>
  Schema.is(save.success)(call.reply) && isDeepStrictEqual(receipt.reply, call.reply)
export const announcedOnce: Check = (_, call) => {
  const [event] = call.events
  return call.events.length === 1 && event?.name === "saved" &&
    Schema.is(Notes.events.saved)(event.data) && Schema.is(save.success)(call.reply) &&
    isDeepStrictEqual(event.data, call.reply)
}

export function onSave(...checks: [Check, ...Check[]]) {
  return (receipt: unknown, call: unknown) => {
    if (!Schema.is(Receipt)(receipt) || !Schema.is(Observed)(call) ||
        receipt.id !== call.id) return "inconclusive"
    return checks.every(check => check(receipt, call)) ? "pass" : "fail"
  }
}

export const saved = onSave(matchesRequest, matchesReceipt, announcedOnce)
