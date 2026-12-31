// Change a disposable copy of the input or the reader's output, never the journal.
const change = edit => (real, target, facts) => {
  if (!Array.isArray(facts?.rows)) return real(target, facts)
  const copy = structuredClone(facts)
  edit(copy, target)
  return real(target, copy)
}
const report = edit => (real, target, facts) => {
  const result = structuredClone(real(target, facts))
  if (result.kind === 'found') edit(result)
  return result
}
const each = edit => report(({ calls }) => {
  for (const call of calls) call.outcome = edit(call.outcome) ?? call.outcome
})
const order = ['success', 'refusal', 'unanswered']
export const variants = {
  original: (real, target, facts) => real(target, facts),
  'reverse-links': change(read => {
    const links = read.rows.filter(row => row?.kind !== 'call')
    read.rows = read.rows.map(row => row?.kind === 'call' ? row : links.pop())
  }),
  'wrong-notebook': change((read, target) => { read.notebook = target }),
  'reuse-delivery': change(({ rows }) => {
    // Ignore a delivery collision by matching on the request ID instead.
    const ids = [...new Set(rows.filter(r => r?.kind === 'issued').map(r => r.call?.id))]
    for (const row of rows) if (row?.delivery && row.call) row.delivery = ids.indexOf(row.call.id) + 1
  }),
  'reuse-request': change(({ rows }) => {
    const seen = new Map()
    for (const row of rows) if (row?.kind === 'call' && row.call) {
      const { id, input } = row.call
      if (seen.has(id) && JSON.stringify(input) !== seen.get(id)) {
        for (const r of rows) if (r?.call?.id === id && JSON.stringify(r.call.input) === JSON.stringify(input)) {
          r.call.id = `${id}-again`
        }
      }
      seen.set(id, JSON.stringify(input))
    }
  }),
  'unchecked-unanswered-id': change(({ rows }) => {
    // Pretend a second issuance can reuse an ID until it has an answer.
    const used = new Set()
    for (const row of rows) if (row?.kind === 'call' && row.call) {
      const sent = rows.find(r => r?.kind === 'issued' && r.source === row.message)
      if (used.has(row.call.id) && sent?.call && !rows.some(r =>
        ['answer', 'refusal'].includes(r?.kind) && r.delivery === sent.delivery)) {
        const id = `${row.call.id}-pending`
        row.call = { ...row.call, id }
        sent.call = { ...sent.call, id }
      }
      used.add(row.call.id)
    }
  }),
  'assume-applied': change(({ rows }) => {
    for (const row of rows) if (['answer', 'refusal'].includes(row?.kind) &&
      !rows.some(r => r?.kind === 'applied' && r.source === row.message)) {
      rows.push({ kind: 'applied', source: row.message })
    }
  }),
  'invent-issuance': change(({ rows }) => {
    for (const row of rows) if (row?.kind === 'call' && !rows.some(r => r?.kind === 'issued' && r.source === row.message)) {
      rows.push({ kind: 'issued', source: row.message, call: row.call, delivery: rows.length + 1 })
    }
  }),
  'null-is-missing': each(o => o.reply === null ? { kind: 'unanswered' } : undefined),
  'refusal-hides-neighbors': (real, target, facts) => {
    const read = real(target, facts)
    return read.calls?.some(c => c.outcome.kind === 'refusal') ? { kind: 'unknown' } : read
  },
  'group-by-kind': report(({ calls }) => calls.sort((a, b) => order.indexOf(a.outcome.kind) - order.indexOf(b.outcome.kind))),
  'refusal-is-success': each(o => o.kind === 'refusal' ? { kind: 'success', reply: o.reply, events: [] } : undefined),
}
