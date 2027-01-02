import assert from 'node:assert/strict'
import test from 'node:test'
import { hint, parseRoute, read } from '@kalfa/fabsh'

test('the two-call adapter and hint agree with the script tree; earlier edges stay distinct', () => {
  const source = `on @pr#commented (
    -> @repair:propose
    -> @checks:verify
    on NeedsDecision -> @pr:flag
  )`
  assert.deepEqual(parseRoute(source), {
    when: ['pr', 'commented'], call: ['repair', 'propose'], then: ['checks', 'verify'],
    onError: ['NeedsDecision', 'pr', 'flag'],
  })
  const { nodes, faults } = read(source, 'script')
  assert.deepEqual(faults, [])
  assert.equal(nodes.length, 1)
  assert.equal(nodes[0]._tag, 'handler')
  assert.deepEqual(nodes[0].refusal.failure.call.target, ['pr', 'flag'])
  assert.equal(hint(source, 'script', source.indexOf('#')).expected, 'event')
  assert.throws(() => parseRoute(source.replace('-> @repair', '-> { id: .id } -> @repair')))
  assert.throws(() => parseRoute(source + '\non @pr#commented -> @pr:flag'))

  const edge = '@pr: commented -> @repair.propose'
  assert.deepEqual(read(edge, 'script').faults, [])
  assert.throws(() => parseRoute(edge))
})
