export const valid = ['original', 'copy']
export const faulty = [
  'ignore-unexpected-ids',
  'ignore-unbound-receipts',
  'ignore-held-receipts',
  'ignore-preparation-order',
  'ignore-delivery-order',
  'ignore-prepared-notebook',
  'ignore-received-text',
]

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const text = value => typeof value === 'string' && value.length > 0
const list = (value, matches) => Array.isArray(value) && Array.from(value).every(matches)
const receipt = row => record(row) && text(row.id) && typeof row.text === 'string'
const preparation = row => receipt(row) && ['ada', 'noor', 'scout'].includes(row.actor)
  && ['notes', 'other'].includes(row.name) && (row.notebook === null || text(row.notebook))

function journals(addresses, entries, matches) {
  return record(addresses) && record(entries)
    && Object.keys(addresses).length === Object.keys(entries).length
    && Object.keys(addresses).every(key => text(addresses[key])
      && Object.hasOwn(entries, key) && list(entries[key], matches))
}

function copyRows(entries) {
  return Object.fromEntries(Object.entries(entries).map(([key, rows]) =>
    [key, rows.map(row => ({ ...row }))]))
}

function inOrder(ids) {
  const ranks = new Map(ids.map((id, i) => [id, i]))
  const rank = row => ranks.get(row.id) ?? ids.length
  return rows => rows.sort((a, b) => rank(a) - rank(b))
}

export function wrap(version, check) {
  if (version !== 'copy' && !faulty.includes(version)) return check
  return (plan, evidence) => {
    if (!record(plan) || !list(plan.prepared, row => preparation(row) && text(row.flow))
      || !list(plan.sent, text) || !record(evidence)
      || !journals(evidence.flows, evidence.prepared, preparation)
      || !journals(evidence.books, evidence.received, receipt)) return check(plan, evidence)

    const prepared = copyRows(evidence.prepared)
    const received = copyRows(evidence.received)
    const byId = new Map(plan.prepared.map(row => [row.id, row]))
    const sent = new Set(plan.sent)
    const known = row => byId.has(row.id)
    const rewrite = (entries, change) => {
      for (const key of Object.keys(entries)) entries[key] = change(entries[key])
    }

    switch (version) {
      case 'ignore-unexpected-ids':
        rewrite(prepared, rows => rows.filter(known))
        rewrite(received, rows => rows.filter(known))
        break
      case 'ignore-unbound-receipts':
        rewrite(received, rows => rows.filter(row => byId.get(row.id)?.notebook !== null))
        break
      case 'ignore-held-receipts':
        rewrite(received, rows => rows.filter(row => !known(row)
          || byId.get(row.id).notebook === null || sent.has(row.id)))
        break
      case 'ignore-preparation-order':
        rewrite(prepared, inOrder(plan.prepared.map(row => row.id)))
        break
      case 'ignore-delivery-order':
        rewrite(received, inOrder(plan.sent))
        break
      case 'ignore-prepared-notebook':
        rewrite(prepared, rows => rows.map(row => known(row)
          ? { ...row, notebook: byId.get(row.id).notebook } : row))
        break
      case 'ignore-received-text':
        rewrite(received, rows => rows.map(row => known(row)
          ? { ...row, text: byId.get(row.id).text } : row))
        break
    }
    return check({ ...plan, prepared: plan.prepared.map(row => ({ ...row })), sent: [...plan.sent] },
      { ...evidence, flows: { ...evidence.flows }, books: { ...evidence.books }, prepared, received })
  }
}
