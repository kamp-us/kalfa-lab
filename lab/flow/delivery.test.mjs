import assert from 'node:assert/strict'
import test from 'node:test'
import { delivered, delivery, originalRecipient, originalProposal } from './Delivery.laws.mjs'
import { trace } from './recipient.mjs'

function observe(origin, target) {
  const sent = target.attempts.find(a => a.kind === 'send' && a.request.target[0] === 'checks')
  const repaired = origin.attempts.find(a => a.kind === 'send' && a.request.target[0] === 'repair')
  assert.ok(sent && repaired, 'need both sends as evidence')
  return {
    expected: { notebook: origin.notebook, id: sent.request.id, proposal: repaired.outcome.value },
    actual: target,
  }
}

test('two matching verdicts can hide two wrong deliveries', async () => {
  const [held, fresh, restored] = await trace(false)
  const a = observe(held, restored), b = observe(fresh, fresh)
  for (const [right, other] of [[a, b], [b, a]]) {
    assert.equal(delivered(right), 'pass')
    assert.equal(delivered(JSON.parse(JSON.stringify(right))), 'pass')
    const evaluate = changes => {
      const row = { ...right, actual: { ...right.actual, ...changes } }
      return [delivery(originalRecipient)(row), delivery(originalProposal)(row), delivered(row)]
    }
    const wrongBook = { notebook: other.actual.notebook }
    const swapped = { checks: other.actual.checks }
    assert.deepEqual(evaluate(wrongBook), ['fail', 'pass', 'fail'])
    assert.deepEqual(evaluate(swapped), ['pass', 'fail', 'fail'])
    assert.deepEqual(evaluate({ ...wrongBook, ...swapped }), ['fail', 'fail', 'fail'])
    const incomplete = structuredClone(right)
    delete incomplete.actual.checks
    assert.equal(delivered(incomplete), 'inconclusive')
    assert.equal(delivery(originalRecipient)(incomplete), 'pass')
    incomplete.actual.notebook = other.actual.notebook
    assert.equal(delivered(incomplete), 'fail')
    const noJournal = structuredClone(right)
    delete noJournal.actual.accepted
    assert.equal(delivered(noJournal), 'inconclusive')
    assert.equal(delivery(originalProposal)(noJournal), 'pass')
    noJournal.actual.notebook = other.actual.notebook
    assert.equal(delivered(noJournal), 'fail')
    const noBook = structuredClone(right)
    delete noBook.actual.notebook
    assert.equal(delivered(noBook), 'inconclusive')
    noBook.actual.accepted[0].input.patch += '!'
    assert.equal(delivered(noBook), 'fail')
    assert.equal(evaluate({ checks: null })[2], 'fail')
    assert.equal(evaluate({ checks: [] })[2], 'fail')
  }
})
