// Companions to the reader variants. Corrupt one comparison at a time.
const matching = check => (real, receipt, report) => {
  const call = report.calls?.find(c => c.id === receipt?.id)
  const verdict = real(receipt, report)
  return call && receipt?.notebook === report.notebook ? check(receipt, call, report) ?? verdict : verdict
}
export const variants = {
  original: (real, receipt, report) => real(receipt, report),
  copy: (real, receipt, report) => real(structuredClone(receipt), structuredClone(report)),
  wrongNotebook: (real, receipt, report) => real(receipt?.notebook ? { ...receipt, notebook: report.notebook } : receipt, report),
  waitingMismatch: matching((_, call) => call.outcome.kind === 'unanswered' ? 'inconclusive' : undefined),
  neighborMask: matching((_, call, report) => report.calls.some(c => c !== call && c.outcome.kind === 'unanswered')
    ? 'inconclusive' : undefined),
  shallowInput: (real, receipt, report) => {
    const call = report.calls?.find(c => c.id === receipt?.id)
    if (!call?.input || !receipt?.input) return real(receipt, report)
    const input = structuredClone(receipt.input)
    for (const key of Object.keys(input)) {
      if (input[key] && typeof input[key] === 'object' && !Array.isArray(input[key]) && Object.hasOwn(call.input, key)) {
        input[key] = call.input[key]
      }
    }
    return real({ ...receipt, input }, report)
  },
  ignoresReply: (real, receipt, report) => {
    const call = report.calls?.find(c => c.id === receipt?.id)
    if (!call || !Object.hasOwn(receipt?.outcome ?? {}, 'reply')) return real(receipt, report)
    if (call.outcome.kind === 'unanswered') return real(receipt, report)
    return real({ ...receipt, outcome: { ...receipt.outcome, reply: call.outcome.reply } }, report)
  },
}
