import assert from 'node:assert/strict'

export async function check(run) {
  const a = { repository: 'team/fern', intent: 'fix retry logic', scope: 'lib/net' }
  const b = { scope: 'docs/v2', repository: 'team/pine', intent: 'update examples' }
  const reordered = ({ repository, intent, scope }) => ({ intent, scope, repository })
  const first = { revision: 'rev-12', body: 'Timeout is too short.' }
  const second = { revision: 'rev-13', body: 'Retry count is missing.' }
  const other = { revision: 'v2.1', body: 'Example uses old syntax.' }
  const later = { revision: 'v2.2', body: 'Add the new option.' }
  const blocked = { revision: 'rev-99', body: 'Do not apply this.' }
  const steps = [
    { room: 'a', args: a, comment: first },
    { room: 'b', args: b, comment: other },
    { room: 'a', args: { ...a, scope: b.scope }, comment: blocked },
    { room: 'b', args: { ...b, scope: a.scope }, comment: blocked },
    { room: 'a', args: reordered(a), comment: second },
    { room: 'b', args: reordered(b), comment: later },
    { room: 'a', args: b },
    { room: 'b', args: b },
    { room: 'a', args: { ...a, repository: b.repository }, comment: blocked },
    { room: 'b', args: { ...b, intent: a.intent }, comment: blocked },
    { room: 'a', args: { ...a, intent: b.intent }, comment: blocked },
    { room: 'b', args: { ...b, repository: a.repository }, comment: blocked },
    { room: 'a', args: a, comment: second },
    { room: 'b', args: b, comment: later },
    { room: 'a', args: reordered(a) },
    { room: 'b', args: reordered(b) },
  ]
  const frames = await run(structuredClone(steps))
  assert.ok(Array.isArray(frames))
  assert.equal(frames.length, steps.length)

  const ids = new Set()
  const rooms = new Map()
  for (const [index, { room, args, comment }] of steps.entries()) {
    const frame = frames[index]
    const label = `step ${index + 1} room ${room}`
    if (!rooms.has(room)) {
      const children = {}
      for (const name of ['pr', 'repair', 'verifier']) {
        const notebook = frame.children[name].notebook
        assert.equal(typeof notebook, 'string', `${label} ${name} notebook`)
        assert.ok(notebook.length > 0, `${label} ${name} empty notebook`)
        assert.ok(!ids.has(notebook), `${label} ${name} reused notebook`)
        ids.add(notebook)
        children[name] = { notebook, args: { repository: args.repository } }
      }
      rooms.set(room, { original: args, children, reviews: [] })
    }
    const { original, children, reviews } = rooms.get(room)
    const accepted = Object.keys(original).every(key => args[key] === original[key])
    if (accepted && comment) {
      reviews.push({
        revision: comment.revision,
        problem: comment.body,
        intent: original.intent,
        scope: original.scope,
      })
    }
    assert.deepEqual(frame, { accepted, children, reviews }, label)
  }
}
