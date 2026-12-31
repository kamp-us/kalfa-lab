// Read a trusted Lab journal from birth. An issued call may not have an answer yet.
// Only this layer knows the storage layout. Don't join rows or hand out private cells.
const call = ({ id, operation, input }) => ({ id, operation, input })

export function project(entries) {
  const records = entries.map(entry => JSON.parse(entry.record).record)
  const birth = records.shift()
  if (birth?._tag !== 'birth') return
  const init = new Set()
  const rows = []
  for (const row of records) {
    if (row._tag === 'confirmed') continue
    if (row._tag === 'message') {
      const { id: message, msg } = row
      if (msg._tag === 'init_ok' || msg._tag === 'tool_answer') {
        init.add(message)
      } else if (msg._tag === 'call') {
        rows.push({ kind: 'call', message, call: call(msg) })
      } else if (msg._tag === 'step_ok' || msg._tag === 'step_err') {
        let key
        try { key = JSON.parse(message) } catch { return }
        if (!Array.isArray(key) || key.length !== 3 || key[0] !== 'answer' || key[2] !== 0) return
        if (msg.cmd?._tag !== 'step') return
        const link = { message, delivery: key[1], call: call(msg.cmd) }
        if (msg._tag === 'step_err') {
          if (msg.error?._tag !== 'declined' || !Object.hasOwn(msg.error, 'reply')) return
          rows.push({ kind: 'refusal', ...link, reply: msg.error.reply })
        } else {
          if (!Array.isArray(msg.value?.events)) return
          const events = msg.value.events.map(({ name, data }) => ({ name, data }))
          rows.push({ kind: 'answer', ...link, reply: msg.value.reply, events })
        }
      } else return
    } else if (row._tag === 'applied') {
      const source = row.sourceId
      if (init.has(source)) continue
      if (row.owed.length === 0) rows.push({ kind: 'applied', source })
      else if (row.owed.length === 1 && row.owed[0].effect._tag === 'step') {
        const { id, effect } = row.owed[0]
        rows.push({ kind: 'issued', source, delivery: id, call: call(effect) })
      } else return
    } else return
  }
  return { notebook: birth.state.notebook, rows }
}
