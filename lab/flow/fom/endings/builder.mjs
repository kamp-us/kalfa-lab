import assert from 'node:assert/strict'

const ordinary = `events received { commentId }
on @pr#commented
  -> { commentId: .id }
  -> #received`
const final = ordinary.replaceAll('received', 'received!')
const comment = (id, cut) => ({ op: 'comment', id, body: 'private:' + id, ...(cut ? { cut } : {}) })
const restart = { op: 'restart' }, inspect = { op: 'inspect' }
const parent = { op: 'parent', id: 'P2' }
const event = commentId => ({ name: 'received', data: { commentId } })
const first = '009', second = '9'
const one = { handled: [first], events: [event(first)], ending: null, audit: [event(first)], parent: [], exit: null }
const ended = { ...one, ending: event(first) }
const two = { ...one, handled: [first, second], events: [event(first), event(second)], audit: [event(first), event(second)] }
const pinged = row => ({ ...row, parent: [parent.id] })
const saved = row => ({ ...row, audit: [], exit: 71 })
const audited = row => ({ ...row, exit: 72 })

// Six histories, 36 observations. Expectations are fixed before invoking the subject.
export async function check(run) {
  async function history(source, pairs) {
    const actual = await run({ source, steps: structuredClone(pairs.map(([step]) => step)) })
    const expected = pairs.map(([, row]) => row)
    assert.deepEqual(actual, expected)
    // Don't mutate a recording another check might share. References may be
    // shared inside one snapshot, but not between snapshots.
    const owner = new WeakMap()
    function visit(value, index) {
      if (value === null || typeof value !== 'object') return
      if (owner.has(value)) return assert.equal(owner.get(value), index, 'shared snapshot reference')
      owner.set(value, index)
      for (const child of Object.values(value)) visit(child, index)
    }
    actual.forEach(visit)
  }
  for (const [source, initial, next] of [[ordinary, one, two], [final, ended, ended]]) {
    await history(source, [
      [comment(first), initial], [comment(second), next], [parent, pinged(next)],
      [restart, pinged(next)], [inspect, pinged(next)],
    ])
  }
  await history(ordinary, [
    [comment(first, 'saved'), saved(one)], [restart, one], [inspect, one],
    [comment(second, 'audited'), audited(two)], [restart, two], [restart, two], [parent, pinged(two)],
  ])
  await history(final, [
    [comment(first, 'audited'), audited(ended)], [restart, ended], [comment(second), ended],
    [restart, ended], [inspect, ended], [parent, pinged(ended)],
  ])
  for (const cut of ['saved', 'audited']) {
    const race = { op: 'race', first, second, cut }
    await history(final, [
      [race, cut === 'saved' ? saved(ended) : audited(ended)], [restart, ended],
      [parent, pinged(ended)], [comment('other'), pinged(ended)], [restart, pinged(ended)],
      [inspect, pinged(ended)], ...(cut === 'saved' ? [[{ op: 'parent', id: 'P3' }, { ...ended, parent: ['P2', 'P3'] }]] : []),
    ])
  }
}
