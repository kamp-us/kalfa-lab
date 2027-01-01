import assert from 'node:assert/strict'

// Hold rows fixed while switching paths, then change rows on the same path.
// Check an uninterrupted pair as well as new work after a completed restart.
export async function check(run) {
  const a = { id: 31, text: 'a.+: first: private' }
  const b = { id: 4, text: 'b:' }
  const c = { id: 2, text: 'a.+:last' }
  const rows = [a, b, { id: 12, text: 'a.+x: near' }, c, { id: 5, text: 'x a.+: not a prefix' }]
  const scan = (path, change, notes) => ({ op: 'export', path, change, notes })
  const restart = { op: 'restart' }, inspect = { op: 'inspect' }
  const steps = [inspect, scan('a.+', 'one', rows), scan('b', 'two', rows), restart, inspect, inspect,
    scan('b', 'three', [a, c]), scan('a.+', 'four', []), scan('a.+', 'five', [c, a]), restart, inspect, inspect]
  const matches = [[a, c], [b], [], [], [c, a]]
  for (const forward of [true, false]) {
    const expected = { inputs: [], replies: [], emitted: [], history: [], received: [], reads: 0, sends: 0 }
    let actual
    try { actual = await run({ forward, steps: structuredClone(steps) }) }
    catch (error) { assert.fail(`forward=${forward}: run threw ${error.stack ?? error}`) }
    assert.ok(Array.isArray(actual) && actual.length === steps.length, 'need one snapshot per step')
    for (const [index, { op, ...input }] of steps.entries()) {
      if (op === 'export') {
        const { path, change } = input
        const notes = matches[expected.sends]
        const event = { name: 'reported', data: { path, change, ids: notes.map(n => n.id) } }
        expected.inputs.push(input)
        expected.replies.push({ path, change, notes })
        expected.emitted.push(event)
        if (forward) {
          expected.history.push(event)
          expected.received.push(event)
        }
        expected.reads++
        expected.sends++
      }
      const where = `forward=${forward} step ${index + 1} (${op})`
      for (const key of Object.keys(expected)) {
        assert.deepEqual(actual[index]?.[key], expected[key], `${where}: wrong ${key}`)
      }
      assert.deepEqual(actual[index], expected, `${where}: unexpected snapshot fields`)
    }
  }
}
