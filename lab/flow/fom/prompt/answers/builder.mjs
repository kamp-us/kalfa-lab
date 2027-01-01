import assert from 'node:assert/strict'

const save = (book, text) => ({ op: 'save', book, text })
const search = (book, text) => ({ op: 'search', book, text })
const answers = { op: 'answers' }
const restart = { op: 'restart' }

function fresh(value, used, at) {
  assert.equal(typeof value, 'string', at)
  assert.ok(value.length > 0 && !used.has(value), at)
  used.add(value)
  return value
}

async function history(run, steps) {
  const rows = await run(structuredClone(steps))
  assert.ok(Array.isArray(rows))
  assert.equal(rows.length, steps.length)
  const physical = () => ({ next: 7, active: [] })
  let mine = physical(), can = physical()
  const identities = new Set(), requests = new Set()
  const submissions = [], calls = [], saved = []
  for (const [i, { op, book, text, id, lose }] of steps.entries()) {
    const at = `${i + 1}: ${JSON.stringify(steps[i])}`
    const row = rows[i]
    const target = book === 'mine' ? mine : can
    let reply = null
    if (op === 'save') {
      const send = row.calls[calls.length]
      target.identity ??= fresh(send.notebook, identities, `${at}: notebook`)
      const request = fresh(send.request, requests, `${at}: request`)
      const notebook = target.identity
      const input = { book, notebook, request, text }
      calls.push({ method: 'send', ...input })
      let result = { kind: 'refused', error: 'InvalidNote' }
      if (text.trim()) {
        const note = { id: target.next++, text }
        target.active.push(note)
        saved.push({ notebook, ...note })
        result = { kind: 'saved', book, ...note }
      }
      submissions.push({ input, answer: { book, text, request, reply: result } })
      if (!lose) reply = result
    } else if (op === 'answers') {
      reply = submissions.map(s => s.answer)
      // Submission order is required for display, not for scheduling independent reads.
      const pending = new Map(submissions.map(({ input }) => [input.request, input]))
      for (const { request } of row.calls.slice(calls.length)) {
        assert.ok(pending.has(request), `${at}: unexpected or repeated lookup`)
        calls.push({ method: 'lookup', ...pending.get(request) })
        pending.delete(request)
      }
      assert.equal(pending.size, 0, `${at}: missing lookup`)
    } else if (op === 'archive') {
      target.active = target.active.filter(note => note.id !== id)
    } else if (op === 'swap') {
      ;[mine, can] = [can, mine]
    } else if (op === 'search') {
      reply = { kind: 'found', book, notes: target.active.filter(note => note.text.includes(text)) }
    } else {
      assert.equal(op, 'restart')
    }
    assert.deepEqual(row.reply, reply, `${at}: reply`)
    assert.deepEqual(row.calls, calls, `${at}: Save traffic`)
    assert.deepEqual(row.saved, saved, `${at}: commits`)
  }
}

export async function check(run) {
  const twin = '  blue  take  '
  await history(run, [
    answers,
    { ...save('mine', twin), lose: true }, save('mine', twin),
    restart, answers,
    { op: 'archive', book: 'mine', id: 7 }, search('mine', 'blue'),
    answers, answers,
    save('mine', '   '), save('mine', 'blue take'), answers, search('mine', 'blue'),
  ])
  await history(run, [
    { ...save('can', 'take one'), lose: true }, save('mine', 'take one'),
    save('can', ' '), answers,
    { op: 'swap' }, answers,
    save('mine', 'take two'), save('can', 'take three'), search('mine', 'take'),
    restart, answers,
  ])
}
