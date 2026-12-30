import assert from 'node:assert/strict'
import test from 'node:test'
import { hint, parseRoute, read } from '@kalfa/fabsh'

test('the experimental entry accepts a route, not a new reading of old scripts', () => {
  const source = `on @pr#commented (
    -> @repair:propose
    -> @checks:verify
    on NeedsDecision -> @pr:flag
  )`
  assert.deepEqual(parseRoute(source), {
    when: ['pr', 'commented'], call: ['repair', 'propose'], then: ['checks', 'verify'],
    onError: ['NeedsDecision', 'pr', 'flag'],
  })
  const { faults } = read(source, 'script')
  assert.equal(faults[0]?.code, 'trailing-text')
  assert.deepEqual(hint(source, 'script', source.indexOf('#')).refusal, faults[0])

  const edge = '@pr: commented -> @repair.propose'
  assert.deepEqual(read(edge, 'script').faults, [])
  assert.throws(() => parseRoute(edge))
})
