import assert from 'node:assert/strict'

const mix = './exports/mix.wav'
const other = './exports/other.wav'
const open = client => [{ op: 'open', client }]
const close = client => [{ op: 'close', client }]
const restart = [{ op: 'restart' }]
const line = (client, text, reply = { kind: 'error' }) => [{ op: 'line', client, text }, reply]
const start = (client, book, accepted = true) => line(client,
  `remind with { book: @${book} } as today`,
  accepted ? { kind: 'started', alias: 'today', book } : undefined)
const save = (client, book, row) => line(client, `@${book}:save --text "${row.text}"`,
  { kind: 'saved', book, ...row })
const scan = (path, notes, ids) => [{ op: 'scan', path }, null, notes, ids]

async function history(run, cases) {
  const observations = await run(cases.map(([step]) => step))
  assert.equal(observations.length, cases.length)
  const reviews = [], reports = [], changes = new Set()
  for (const [i, [step, reply = null, notes, ids]] of cases.entries()) {
    const at = `step ${i + 1}: ${JSON.stringify(step)}`
    const actual = observations[i]
    if (reply?.kind === 'error') assert.equal(actual.reply?.kind, 'error', at)
    else assert.deepEqual(actual.reply, reply, at)
    if (notes !== undefined) {
      const { path } = step
      const change = actual.reviews[reviews.length]?.change
      assert.equal(typeof change, 'string', at)
      assert.ok(change.length && !changes.has(change), at)
      changes.add(change)
      reviews.push({ path, change, notes })
      reports.push({ path, change, ids })
    }
    assert.deepEqual(actual.reviews, reviews, `${at}: Brief inputs`)
    assert.deepEqual(actual.reports, reports, `${at}: listener receipts`)
  }
}

export async function check(run) {
  const c7 = { id: 7, text: `${mix}: Can take` }
  const m7 = { id: 7, text: `${mix}: my take` }
  const c8 = { ...c7, id: 8 }
  const c9 = { id: 9, text: `${mix}.bak: not this one` }
  const c10 = { id: 10, text: `${other}: separate take` }
  await history(run, [
    open('a'), open('b'), start('a', 'can'),
    save('a', 'can', c7), save('b', 'mine', m7),
    scan(mix, [c7], [7]),
    start('b', 'mine', false), close('a'),
    line('b', '@can:save --text "   "', { kind: 'refused', error: 'InvalidNote' }),
    save('b', 'can', c8), save('b', 'can', c9),
    scan('./exports/sub/mix.wav'), close('b'),
    scan(mix, [c7, c8, c9], [7, 8]),
    restart, scan(mix, [c7, c8, c9], [7, 8]),
    open('a'), start('a', 'can', false), save('a', 'can', c10), close('a'),
    scan(other, [c7, c8, c9, c10], [10]),
  ])

  const m8 = { id: 8, text: `prefix ${mix}: not a match` }
  await history(run, [
    open('b'), start('b', 'mine'), scan(mix, [], []),
    save('b', 'mine', m7), save('b', 'can', c7),
    line('b', '@missing:save --text "wrong book"'), line('b', '@mine:save'),
    close('b'), restart, scan(mix, [m7], [7]),
    open('b'), save('b', 'mine', m8), scan('./renders/mix.wav'), close('b'),
    scan(mix, [m7, m8], [7]),
  ])
}
