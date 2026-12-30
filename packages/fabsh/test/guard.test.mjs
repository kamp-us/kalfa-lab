import assert from 'node:assert/strict'
import test from 'node:test'
import { read, hint } from '@kalfa/fabsh'

const source = '@mine: saved -> @today.heard { id: id }'

test('an identity map is explicit, with a separate location for each id', () => {
  const { nodes: [route] } = read(source, 'script')
  assert.ok(Array.isArray(route?.to?.map), 'explicit map is missing')
  assert.deepEqual(route.to.map.map(({ field, value }) => [
    field.text, value.text, field.range.start, value.range.start,
  ]), [['id', 'id', source.indexOf('id'), source.lastIndexOf('id')]])
})

test('an immediate repeat belongs to its own revision, even with unchanged text', () => {
  for (const revision of ['007', '7', '007']) {
    const handle = { path: 'notes.fab', revision }
    assert.deepEqual(hint(source, 'script', 9, handle).range, {
      start: 7, end: 12, source: handle,
    })
  }
})

test('two listeners for one event keep their own addresses in the same script', () => {
  const text = source + '\n' + source.replace('@today', '@later')
  const { nodes, faults } = read(text, 'script')
  assert.deepEqual(faults, [])
  assert.deepEqual(nodes.map(n => n.to.actor.text), ['today', 'later'])
})
