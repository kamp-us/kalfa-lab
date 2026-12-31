import assert from 'node:assert/strict'
import test from 'node:test'
import { agreesWith } from './outcome.laws.ts'
import { outcomes, reconstruct } from './history.ts'
import { project } from './facts.mjs'

// The same JSON is legal as a success value. Only the recorded message distinguishes it.
const reply = { _tag: 'InvalidNote' }
const request = { id: '007', operation: 'inspect', input: { text: ' ' } }
const receipt = { notebook: 'mine', ...request, outcome: { kind: 'refusal', reply } }
const error = { _tag: 'declined', reply }
const value = { reply, events: [], writes: { private: true } }
const unknown = { kind: 'unknown' }
function records(answer) {
  const cmd = { ...request, _tag: 'step', cells: null }
  const id = '["answer",17,0]'
  return [
    { _tag: 'birth', state: { notebook: 'mine' } },
    { _tag: 'message', id: 'a', msg: { ...request, _tag: 'call' } },
    { _tag: 'applied', sourceId: 'a', owed: [{ id: 17, effect: cmd }] },
    { _tag: 'message', id, msg: { ...answer, cmd } },
    { _tag: 'applied', sourceId: id, owed: [] },
  ].map(record => ({ record: JSON.stringify({ record }) }))
}
const read = entries => outcomes('mine', project(entries))
const refused = records({ _tag: 'step_err', error })
const accepted = records({ _tag: 'step_ok', value })

test('the caller can challenge the answer kind independently of the reply and events', () => {
  const ok = { notebook: 'mine', ...request, outcome: { kind: 'success', reply } }
  assert.deepEqual(read(refused), { kind: 'found', notebook: 'mine', calls: [{ ...request, outcome: receipt.outcome }] })
  assert.deepEqual(read(accepted), { kind: 'found', notebook: 'mine', calls: [{ ...request, outcome: { ...ok.outcome, events: [] } }] })
  for (const [entries, right, wrong] of [[refused, receipt, ok], [accepted, ok, receipt]]) {
    const report = read(entries)
    assert.equal(agreesWith(right, report), 'pass')
    for (const change of [wrong, { operation: 'save' }, { input: { text: ' ', extra: false } },
      { outcome: { ...right.outcome, reply: { ...reply, extra: false } } }]) {
      assert.equal(agreesWith({ ...right, ...change }, report), 'fail')
    }
    for (const missing of [undefined, { ...right, notebook: undefined }, { ...right, notebook: 'other' },
      { ...right, id: '7' }, { ...right, outcome: {} }]) {
      assert.equal(agreesWith(missing, report), 'inconclusive')
    }
    assert.equal(agreesWith(right, read(entries.slice(0, 3))), 'inconclusive')
    assert.equal(agreesWith(right, read(entries.slice(0, 1))), 'inconclusive')
    assert.deepEqual(read(entries.slice(0, 4)), unknown, 'answer written but not applied')
  }
  assert.deepEqual(reconstruct('mine', project(refused)), unknown)
})

test('missing or unrecognized error data cannot turn into an unanswered or a refusal', () => {
  for (const problem of [undefined, { reply }, { _tag: 'declined' }, { ...error, _tag: 'unexpected' }]) {
    const report = read(records({ _tag: 'step_err', error: problem }))
    assert.deepEqual(report, unknown)
    assert.equal(agreesWith(receipt, report), 'inconclusive')
  }
  const nullable = { ...error, reply: null }
  assert.equal(agreesWith(receipt, read(records({ _tag: 'step_err', error: nullable }))), 'fail')
})
