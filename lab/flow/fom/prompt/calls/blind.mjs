import assert from 'node:assert/strict'

export async function check(run) {
  const mine = { id: 7, text: 'BlueBird' }
  const can = { id: 7, text: 'RedBird' }
  const save = (book, note) => ({
    actor: book, operation: 'save', input: { text: note.text },
    reply: { kind: 'saved', book, ...note }, event: { name: 'saved', data: note }
  })
  const search = (book, notes) => ({
    actor: book, operation: 'search', input: { text: 'Bird' },
    reply: { kind: 'found', book, notes }
  })
  const archive = { actor: 'mine', operation: 'archive', input: { id: 7 } }
  const undo = { actor: 'mine', operation: 'undoArchive', input: { edit: 41 } }
  const plan = [
    save('mine', mine), save('can', can), search('mine', [mine]), search('can', [can]),
    { ...archive, reply: { kind: 'success', value: { edit: 41 } },
      event: { name: 'archived', data: { id: 7 } } },
    { ...archive, reply: { kind: 'failure', error: { _tag: 'NotActive', id: 7 } } },
    search('mine', []),
    '@mine:archive --id 7.5', '@can:unknown --text Bird', '@can:save --text One --text Two',
    'restart', 'all',
    { ...undo, reply: { kind: 'success', value: mine }, event: { name: 'restored', data: mine } },
    { ...undo, reply: { kind: 'failure', error: { _tag: 'Unavailable' } } },
    save('mine', { ...mine, id: 8 }), search('mine', [mine, { ...mine, id: 8 }]),
    'restart', 'all'
  ]
  const steps = plan.map(item => {
    if (typeof item === 'string') return item.startsWith('@') ? { op: 'line', text: item } : { op: item }
    const [[flag, value]] = Object.entries(item.input)
    return { op: 'line', text: `@${item.actor}:${item.operation} --${flag} ${value}` }
  })
  const rows = await run(steps)
  assert.ok(Array.isArray(rows))
  assert.equal(rows.length, plan.length)
  const books = new Map()
  const sends = new Map()
  const calls = [], events = [], answers = []
  const record = value => assert.ok(value !== null && typeof value === 'object' && !Array.isArray(value))
  const nonempty = value => assert.ok(typeof value === 'string' && value.length > 0)

  for (const [i, item] of plan.entries()) {
    const row = rows[i]
    record(row)
    assert.ok(Array.isArray(row.calls))
    const { reply } = row
    if (item === 'restart') {
      assert.equal(reply, null)
    } else if (item === 'all') {
      assert.deepEqual(reply, answers)
      const pending = new Map(sends)
      for (const lookup of row.calls.slice(calls.length)) {
        record(lookup)
        assert.ok(pending.has(lookup.request), `unexpected lookup at step ${i + 1}`)
        calls.push({ ...pending.get(lookup.request), method: 'lookup' })
        pending.delete(lookup.request)
      }
      assert.equal(pending.size, 0, `missing lookup at step ${i + 1}`)
    } else if (typeof item === 'string') {
      record(reply)
      assert.equal(reply.kind, 'error')
      nonempty(reply.message)
    } else {
      assert.deepEqual(reply, item.reply)
      const { actor, operation, input, event } = item
      const call = row.calls[calls.length]
      record(call)
      const { notebook, request } = call
      nonempty(notebook)
      nonempty(request)
      assert.ok(!sends.has(request), 'reused request')
      if (!books.has(actor)) {
        assert.ok(![...books.values()].includes(notebook), 'shared notebook')
        books.set(actor, notebook)
      }
      const original = { actor, operation, request, input }
      const send = { ...original, method: 'send', notebook: books.get(actor) }
      sends.set(request, send)
      calls.push(send)
      answers.push({ ...original, reply: item.reply })
      if (event) events.push({ actor, ...event })
    }
    assert.deepEqual(row.calls, calls, `calls at step ${i + 1}`)
    assert.deepEqual(row.events, events, `events at step ${i + 1}`)
  }
}
