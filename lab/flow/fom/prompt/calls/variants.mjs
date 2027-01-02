function variant(name, change, valid = false) {
  return {
    name,
    ...(valid ? { valid: true } : {}),
    wrap: run => async steps => {
      const rows = (await run(steps)).map(row => structuredClone(row))
      change(rows, steps)
      return rows
    },
  }
}

function inspections(rows) {
  return rows.filter(row => Array.isArray(row.reply))
}

function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys)
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).reverse().map(
    ([key, item]) => [key, reverseKeys(item)]
  ))
}

export const variants = [
  variant('search lookup reflects subsequent archive', rows => {
    for (const { reply, events } of inspections(rows)) {
      const inactive = new Set()
      for (const { actor, name, data } of events) {
        const key = `${actor}:${data.id}`
        if (name === 'archived') inactive.add(key)
        if (name === 'restored') inactive.delete(key)
      }
      for (const answer of reply) {
        if (answer.reply.kind !== 'found') continue
        answer.reply.notes = answer.reply.notes.filter(
          note => !inactive.has(`${answer.actor}:${note.id}`)
        )
      }
    }
  }),
  variant('save lookup uses other notebook text for same id', rows => {
    const saves = rows.map(row => row.reply).filter(reply => reply?.kind === 'saved')
    for (const { reply } of inspections(rows)) {
      for (const answer of reply) {
        if (answer.reply.kind !== 'saved') continue
        const other = saves.find(save => save.id === answer.reply.id && save.book !== answer.actor)
        if (other) answer.reply.text = other.text
      }
    }
  }),
  variant('inspection omits refusals', rows => {
    for (const row of inspections(rows)) {
      row.reply = row.reply.filter(answer => answer.reply.kind !== 'failure')
    }
  }),
  variant('inspection reverses submission order', rows => {
    for (const { reply } of inspections(rows)) reply.reverse()
  }),
  variant('identical archive attempts share a request', rows => {
    const refusal = rows.find(row => row.reply?.error?._tag === 'NotActive')
    const second = refusal.calls.at(-1)
    const first = refusal.calls.find(call => call.method === 'send' &&
      call.actor === second.actor && call.operation === second.operation &&
      call.input.id === second.input.id)
    const duplicate = second.request
    for (const { calls, reply } of rows) {
      for (const record of calls.concat(Array.isArray(reply) ? reply : [])) {
        if (record.request === duplicate) record.request = first.request
      }
    }
  }),
  variant('lookup serializes integer id as text', rows => {
    for (const { calls } of rows) {
      for (const call of calls) {
        if (call.method === 'lookup' && typeof call.input.id === 'number') {
          call.input = { ...call.input, id: String(call.input.id) }
        }
      }
    }
  }),
  variant('inspection resends instead of looking up', rows => {
    const index = rows.at(-1).calls.findIndex(call => call.method === 'lookup')
    for (const { calls } of rows) {
      if (calls[index]) calls[index].method = 'send'
    }
  }),
  variant('lookup crosses notebook boundary', rows => {
    const calls = rows.at(-1).calls
    const lookup = calls.find(call => call.method === 'lookup')
    const other = calls.find(call => call.actor !== lookup.actor)
    for (const row of rows) {
      for (const call of row.calls) {
        if (call.method === 'lookup' && call.actor === lookup.actor) call.notebook = other.notebook
      }
    }
  }),
  variant('empty preflight diagnostic', rows => {
    rows.find(row => row.reply?.kind === 'error').reply.message = ''
  }),
  variant('restored event delayed one step', rows => {
    const index = rows.findIndex((row, i) => row.events.length > (rows[i - 1]?.events.length ?? 0) &&
      row.events.at(-1).name === 'restored')
    rows[index].events.pop()
  }),
  variant('reverse lookup attempts within each inspection', (rows, steps) => {
    const calls = rows.at(-1).calls
    steps.forEach((step, i) => {
      if (step.op !== 'all') return
      const start = rows[i - 1]?.calls.length ?? 0
      const count = rows[i].calls.length - start
      calls.splice(start, count, ...calls.slice(start, start + count).reverse())
    })
    for (const row of rows) row.calls = structuredClone(calls.slice(0, row.calls.length))
  }, true),
  variant('reverse object keys recursively', rows => {
    rows.forEach((row, i) => { rows[i] = reverseKeys(row) })
  }, true),
]
