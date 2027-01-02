const variant = (name, change, valid = false) => ({
  name,
  ...(valid ? { valid: true } : {}),
  wrap: run => async steps => {
    const rows = (await run(steps)).map(row => structuredClone(row))
    change(rows, steps)
    return rows
  }
})

function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).reverse()
    .map(([key, item]) => [key, reverseKeys(item)]))
}

function relabel(rows) {
  const labels = new Map()
  function label(id) {
    if (!labels.has(id)) labels.set(id, `opaque:${labels.size}:${id}`)
    return labels.get(id)
  }
  for (const { reply, sends, inbox } of rows) {
    if (reply?.kind === 'connected' || reply?.kind === 'present') reply.id = label(reply.id)
    for (const send of sends) {
      send.notebook = label(send.notebook)
      send.request = label(send.request)
    }
    for (const occurrence of inbox) occurrence.id = label(occurrence.id)
  }
}

export const variants = [
  variant('reversed object keys', rows => {
    rows.forEach((row, i) => { rows[i] = reverseKeys(row) })
  }, true),
  variant('consistent opaque labels', relabel, true),
  variant('connection id shared across sources', rows => {
    const first = rows.find(row => row.reply?.kind === 'connected').reply.id
    for (const { reply } of rows) {
      if (reply?.kind === 'connected' || reply?.kind === 'present') reply.id = first
    }
  }),
  variant('existing connection replaced after restart', rows => {
    const restart = rows.findIndex(row => row.reply === null)
    const { reply } = rows.slice(restart + 1).find(row => row.reply?.kind === 'present')
    reply.id = `replacement:${reply.id}`
  }),
  variant('empty unknown event diagnostic', rows => {
    rows.find(row => row.reply?.kind === 'error').reply.message = ''
  }),
  variant('archive clears received history', (rows, steps) => {
    const archive = steps.findIndex(step => step.text?.startsWith('@mine:archive '))
    for (const row of rows.slice(archive)) row.inbox.shift()
  }),
  variant('extra send attempt on repeat connection', rows => {
    const repeat = rows.findIndex(row => row.reply?.kind === 'present')
    const index = rows[repeat].sends.length
    const attempt = structuredClone(rows.at(-1).sends[0])
    const used = new Set(rows.at(-1).sends.map(send => send.request))
    do { attempt.request = `extra:${attempt.request}` } while (used.has(attempt.request))
    for (const row of rows.slice(repeat)) row.sends.splice(index, 0, structuredClone(attempt))
  }),
  variant('request reused', rows => {
    for (const { sends } of rows) if (sends.length >= 2) sends[1].request = sends[0].request
  }),
  variant('occurrence id reused', rows => {
    for (const { inbox } of rows) if (inbox.length >= 2) inbox[1].id = inbox[0].id
  }),
  variant('historical occurrence id changes', rows => {
    const first = rows.findIndex(row => row.inbox.length > 0)
    for (const row of rows.slice(first + 1)) row.inbox[0].id = `changed:${row.inbox[0].id}`
  }),
  variant('receiver notebook changes', rows => {
    for (const { sends } of rows) if (sends.length >= 2) sends[1].notebook = `other:${sends[0].notebook}`
  }),
  variant('delivery not complete at save reply', rows => {
    rows.find(row => row.inbox.length > 0).inbox.pop()
  })
]
