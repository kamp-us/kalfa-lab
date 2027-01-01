import assert from 'node:assert/strict'

const jobs = [
  ['native', '12'],
  ['script', '21'],
  ['lost', '12'],
  ['alias', '21'],
  ['swapped', '12'],
  ['missing', '21', 'Unhandled NeedsDecision from @repair:propose'],
  ['wrong', '12', 'Call must declare tagged error Other'],
  ['typo', '21', 'Missing operation @tool:missing'],
]

function commentFor(digit) {
  const id = `4${digit}`
  return { id, url: `local/${id}`, revision: `rev-${id}`, body: 'Check this edit' }
}

function deliver(frame, comment, swapped) {
  const { id } = comment
  if (id === (swapped ? '41' : '42')) {
    const reason = swapped ? 'Pick a target' : 'Missing context'
    frame.answers.push({ id, kind: 'failure', tag: 'NeedsDecision', instance: true, reason })
    frame.flags.push({ commentId: id, reason })
  } else {
    const value = { comment, patch: 'sample patch' }
    frame.answers.push({ id, kind: 'success', value })
    frame.verified.push(value)
  }
}

function expectedFrames(mode, order, observed) {
  const recovery = mode === 'lost' || mode === 'alias'
  const comments = Array.from(order, commentFor)
  const frame = { outer: [], inner: [], executed: [], answers: [], verified: [], flags: [] }
  const frames = []
  const snapshot = () => frames.push(structuredClone(frame))
  const ids = new Set()

  // Bind only opaque tokens, at first observation. All later uses are predicted.
  function send(role, alias, input) {
    const attempts = frame[role]
    const attempt = observed[frames.length]?.[role]?.[attempts.length]
    const id = attempt?.id
    const notebook = attempts.length ? attempts[0].notebook : attempt?.notebook
    assert.ok(typeof id === 'string' && id.length > 0 && !ids.has(id), `${mode}: ${role} request ID`)
    ids.add(id)
    assert.ok(typeof notebook === 'string' && notebook.length > 0, `${mode}: ${role} notebook`)
    if (role === 'inner') assert.notEqual(notebook, frame.outer[0].notebook)
    attempts.push({ method: 'send', id, notebook, alias, input })
  }

  for (const comment of comments) {
    send('outer', 'repair', comment)
    if (mode !== 'native') send('inner', mode === 'alias' ? 'other' : 'tool', comment)
    frame.executed.push(comment)
    if (!recovery) {
      deliver(frame, comment, mode === 'swapped')
      snapshot()
    }
  }
  if (recovery) {
    snapshot() // both saved, neither delivered
    for (let i = comments.length - 1; i >= 0; i--) {
      for (const attempts of [frame.outer, frame.inner]) {
        attempts.push({ ...attempts[i], method: 'lookup' })
      }
      deliver(frame, comments[i], false)
      snapshot()
    }
    snapshot() // inert restart
  }
  return frames
}

export async function check(run) {
  for (const [mode, order, error = null] of jobs) {
    const rows = await run([{ mode, order }])
    const frames = error === null ? expectedFrames(mode, order, rows[0]?.frames ?? []) : []
    assert.deepStrictEqual(rows, [{ declared: error === null ? true : null, error, frames }], mode)
  }
}
