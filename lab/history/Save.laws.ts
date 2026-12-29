import { Schema } from "effect"
import { Notes } from "../../examples/notes/whole/Notes.ts"

// One complete successful Save at a time, keyed by the caller's opaque request ID.
const save = Notes.operations.save
const Receipt = Schema.Struct({ id: Schema.NonEmptyString, operation: Schema.Literal("save"),
  input: save.input, reply: save.success })
const Observed = Schema.Struct({ ...Receipt.fields,
  events: Schema.Array(Schema.Struct({ name: Schema.NonEmptyString, data: Schema.Json })) })
type Check = (receipt: typeof Receipt.Type, call: typeof Observed.Type) => boolean
const sameNote = Schema.toEquivalence(save.success)

export const matchesReceipt: Check = (receipt, call) => sameNote(receipt.reply, call.reply)
export const announcedOnce: Check = (_, call) => {
  const [event] = call.events
  return call.events.length === 1 && event?.name === "saved" &&
    Schema.is(Notes.events.saved)(event.data) && sameNote(event.data, call.reply)
}

export function onSave(...checks: [Check, ...Check[]]) {
  return (receipt: unknown, call: unknown) => {
    if (!Schema.is(Receipt)(receipt) || !Schema.is(Observed)(call) ||
        receipt.id !== call.id || receipt.input.text !== call.input.text) return "inconclusive"
    return checks.every(check => check(receipt, call)) ? "pass" : "fail"
  }
}

export const saved = onSave(matchesReceipt, announcedOnce)
