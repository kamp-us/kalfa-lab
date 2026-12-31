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
const valid = n => Number.isSafeInteger(n) && n > 0
const answers = rows => rows.filter(r => ['answer', 'refusal'].includes(r?.kind))
const waiting = edit => change(({ rows }) => {
  const replies = answers(rows)
  for (const sent of rows) if (sent?.kind === 'issued' && sent.call &&
    !replies.some(a => a.delivery === sent.delivery)) {
    const request = rows.find(r => r?.kind === 'call' && r.message === sent.source)
    if (request?.call) edit(request, sent, rows, replies)
  }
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
    // Split only existing collisions. Don't fix invalid numbers or unmatched answers.
    const used = new Set(rows.map(r => r?.delivery))
    const seen = new Set()
    let fresh = 1
    for (const sent of rows) if (sent?.kind === 'issued' && valid(sent.delivery)) {
      const d = sent.delivery
      if (seen.has(d)) {
        while (used.has(fresh)) fresh++
        sent.delivery = fresh
        used.add(fresh)
        for (const a of answers(rows)) if (a.delivery === d && a.call?.id === sent.call?.id) a.delivery = fresh
      }
      seen.add(d)
    }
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
  'ignore-waiting-request': waiting((request, sent) => { sent.call = request.call }),
  'reuse-waiting-message': waiting((request, sent, rows, replies) => {
    if (replies.some(a => a.message === request.message)) request.message = sent.source = `waiting-${sent.delivery}`
  }),
  'reuse-waiting-id-changed-input': waiting((request, sent, rows) => {
    if (rows.some(r => r?.kind === 'call' && r.call?.id === request.call.id &&
      JSON.stringify(r.call.input) !== JSON.stringify(request.call.input))) {
      request.call = sent.call = { ...request.call, id: `waiting-${sent.delivery}` }
    }
  }),
  'match-by-id-alone': change(({ rows }) => {
    for (const a of answers(rows)) {
      const sent = rows.find(r => r?.kind === 'issued' && r.call?.id === a.call?.id)
      if (sent && valid(a.delivery)) a.delivery = sent.delivery
    }
  }),
  'trust-refusal-echo': change(({ rows }) => {
    for (const a of answers(rows)) if (a.kind === 'refusal') {
      const sent = rows.find(r => r?.kind === 'issued' && r.delivery === a.delivery)
      if (sent) a.call = sent.call
    }
  }),
  'count-applications': change(({ rows }) => {
    const sources = rows.filter(r => r?.kind === 'applied')
    const replies = answers(rows)
    if (sources.length === replies.length && sources.every(r => typeof r.source === 'string' && r.source)) {
      sources.forEach((row, i) => { row.source = replies[i].message })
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
