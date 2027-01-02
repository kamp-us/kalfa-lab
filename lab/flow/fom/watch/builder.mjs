import assert from 'node:assert/strict'

export async function check(run) {
  for (const [alias, directory, other] of [
    ['files', './exports', './renders'],
    ['incoming', './renders', './exports'],
  ]) {
    const scan = path => ({ op: 'scan', path })
    const file = `${directory}/draft.txt`
    const steps = [
      { op: 'start', alias, directory },
      scan(`${other}/draft.txt`),
      scan(file),
      scan(`${directory}/sub/draft.txt`),
      { op: 'restart' },
      scan(file),
      scan(`${directory}/`),
      scan(`${directory}/.`),
      scan(`${directory}/..`),
      scan(`${directory}/.ready`),
    ]
    const rows = await run(steps)
    assert.ok(Array.isArray(rows))
    assert.equal(rows.length, steps.length)
    const notebook = rows[0]?.notebook
    assert.ok(typeof notebook === 'string' && notebook.length > 0)
    const inputs = [], events = [], reviews = [], reports = []
    const changes = new Set()
    for (const [i, { op, path }] of steps.entries()) {
      const row = rows[i]
      if (op === 'scan') {
        const change = row?.inputs?.[inputs.length]?.change
        assert.ok(typeof change === 'string' && change.length > 0)
        assert.ok(!changes.has(change))
        changes.add(change)
        inputs.push({ path, change })
        if (path === file || path === `${directory}/.ready`) {
          events.push({ path, change })
          reviews.push({ path, change, notes: [] })
          reports.push({ path, change, ids: [] })
        }
      }
      assert.deepEqual(row, { alias, notebook, args: { path: directory }, inputs, events, reviews, reports })
    }
  }
}
