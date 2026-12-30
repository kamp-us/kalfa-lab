import assert from 'node:assert/strict'

// Observe an old result *before* requesting a new one. Comparing only the
// newest result misses both a borrowed source and an overwritten range.
export function retained({ read, hint }) {
  const file = { path: 'notes.fab', revision: '007' }
  const source = '@mine: saved -> @today.heard { id: id }'
  const token = read(source, 'script', file).tokens[0]
  const event = hint(source, 'script', 9, file)
  const missing = hint('@mine:', 'script', 6, file).refusal
  const separate = hint(source, 'script', 9, { ...file })
  const observe = () => [token, event, missing, separate].map(item => ({ ...item.range.source }))
  const before = observe()
  assert.deepEqual(before, Array(4).fill({ ...file }))
  file.revision = '7'
  const revised = observe()
  file.path = 'other.fab'
  const moved = observe()
  for (const row of [revised, moved]) {
    assert.deepEqual(row[0], before[0])
    assert.deepEqual(row[3], before[3])
  }
  return { before, revised, moved }
}
