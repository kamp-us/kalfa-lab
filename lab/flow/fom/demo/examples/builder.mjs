import assert from 'node:assert/strict'

function ci(lines, omitted) {
  const rows = lines.filter(line => /^(push |finish |reopen PR )/.test(line))
  const sha = (i, key) => {
    const match = rows[i]?.match(new RegExp(`^push ${key} ([0-9a-f]{10});`))
    assert.ok(match, `missing push ${key}: ${rows[i]}`)
    return match[1]
  }
  const a = sha(0, 'A'), b = sha(1, 'B')
  assert.notEqual(a, b)
  const passed = `A ${a} passed (check A passed)`
  const failed = `B ${b} failed (check B failed: expected 375 cents, got 128)`
  const pending = `B ${b} pending`
  assert.deepEqual(rows, [
    `push A ${a}; tested A ${a} | current: A ${a} pending`,
    `push B ${b}; tested B ${b} | current: ${pending}`,
    `finish A; report: ${omitted ? 'none' : passed} | current: ${pending}`,
    `finish B; report: ${omitted ? 'none' : failed} | current: B ${b} ${omitted ? 'pending' : 'failed'}`,
    `reopen PR from disk | current: ${omitted ? pending : failed}`,
  ])
}

function events(lines, ...names) {
  return lines.flatMap(line => {
    const name = line.split(/\s/, 1)[0]
    return names.includes(name) ? [[name, JSON.parse(line.slice(name.length))]] : []
  })
}

function overnight(lines, revised) {
  const calls = events(lines, '@verifier:verify', '@pr:flag')
  assert.deepEqual(calls.map(([name, input]) => name === '@verifier:verify'
    ? [name, input.comment.id] : [name, input]), [
    ['@verifier:verify', '41'],
    ['@pr:flag', {commentId: revised ? 'rev-42' : '42', reason: 'Missing context'}],
  ])
}

function remind(lines, book) {
  const path = './exports/mix.wav'
  const notes = book === 'can'
    ? [{id: 7, text: `${path}: check the bass`}]
    : [{id: 7, text: `${path}: lower the kick`}, {id: 8, text: `${path}: soften the snare`}]
  assert.deepEqual(lines.filter(line => line.startsWith('@book =')), [`@book = @${book}`])
  assert.deepEqual(events(lines, '@report:review', '#reported'), ['A', 'B'].flatMap(change => [
    ['@report:review', {path, change, notes}],
    ['#reported', {path, change, ids: notes.map(note => note.id)}],
  ]))
}

function verify(request, {status, stdout, stderr}) {
  const {room, name, edit, start} = request
  if (edit === 'missing' || edit === 'moved') {
    assert.ok(Number.isInteger(status) && status !== 0)
    assert.equal(stdout, '')
    const at = edit === 'missing' ? '9:6' : '10:5'
    const suffix = `${name}.fab:${at}: Missing operation @repo:missing\nAvailable calls: @repo:report\n`
    assert.equal(stderr.slice(stderr.lastIndexOf('/') + 1), suffix)
    return
  }
  assert.equal(status, 0, stderr)
  assert.equal(stderr, '')
  const lines = stdout.split('\n').map(line => line.trimStart())
  if (room === 'ci') ci(lines, edit === 'omit-report')
  if (room === 'overnight') overnight(lines, edit === 'revision')
  if (room === 'remind') remind(lines, start ? 'can' : 'mine')
}

export async function check(run) {
  const name = 'desk'
  const ciFile = {room: 'ci', name, cwd: 'overnight'}
  const overnightFile = {room: 'overnight', name, cwd: 'remind'}
  const remindFile = {room: 'remind', name, cwd: 'ci'}
  const explicit = stem => `${stem} with { book: @can } as today`
  for (const request of [
    {room: 'ci'}, {room: 'overnight'}, {room: 'remind'},
    {room: 'remind', start: explicit('remind')},
    ciFile, {...ciFile, edit: 'omit-report'},
    {...ciFile, edit: 'missing'}, {...ciFile, edit: 'moved'},
    overnightFile, {...overnightFile, edit: 'revision'},
    remindFile, {...remindFile, start: explicit(name)},
  ]) {
    try { verify(request, await run(request)) }
    catch (error) { throw new Error(`${JSON.stringify(request)}: ${error.message}`, {cause: error}) }
  }
}
