import { isDeepStrictEqual } from 'node:util'
import { Schema } from 'effect'
import type { outcomes } from './history.ts'

const Receipt = Schema.Struct({
  notebook: Schema.NonEmptyString, id: Schema.NonEmptyString,
  operation: Schema.NonEmptyString, input: Schema.Json,
  outcome: Schema.Struct({ kind: Schema.Literals(['success', 'refusal']), reply: Schema.Json }),
})

// Compare one caller's observation with History's typed report for that same notebook.
// A receipt says nothing about events, including whether anyone heard them.
export function agreesWith(receipt: unknown, report: ReturnType<typeof outcomes>) {
  if (!Schema.is(Receipt)(receipt) || report.kind !== 'found' || receipt.notebook !== report.notebook) {
    return 'inconclusive'
  }
  const call = report.calls.find(c => c.id === receipt.id)
  if (!call) return 'inconclusive'
  // Issuance already identifies the request, even before its answer exists.
  if (call.operation !== receipt.operation || !isDeepStrictEqual(call.input, receipt.input)) return 'fail'
  if (call.outcome.kind === 'unanswered') return 'inconclusive'
  return call.outcome.kind === receipt.outcome.kind && isDeepStrictEqual(call.outcome.reply, receipt.outcome.reply)
    ? 'pass' : 'fail'
}
