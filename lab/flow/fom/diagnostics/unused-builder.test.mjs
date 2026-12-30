import test from 'node:test'
import assert from 'node:assert/strict'
import { cases } from './cases.mjs'
import { check } from './report.ts'
import { verify } from './outcome.mjs'

const direct = cases.refused.replace('{ patch: $proposal.patch, comment: .comment } -> @verifier:verify', '@verifier:verify')
const removal = alias => ` Remove only the unused ${alias} binding on the success path; keep the -> and the step that follows.`

test('a direct call still needs its arrow after removing the unused binding', async () => {
  const { report } = check(direct)
  assert.equal(report.code, 'fabsh/unavailable-value')
  assert.equal(report.location.line, 12)
  assert.equal(report.relatedLocations.declaration.location.line, 9)
  assert.equal(report.relatedLocations.errorHandler.location.line, 11)
  assert.equal(report.hint, 'Use .reason from the refusal here.' + removal('$proposal'))
  const partial = direct.replace('reason: $proposal.patch', 'reason: .reason')
  assert.throws(() => check(partial), /Unused name \$proposal/)
  await verify(partial.replace('$proposal ->', '->'))
})

test('a success read keeps the original advice', () => {
  assert.equal(check(cases.refused).report.hint, 'Use .reason from the refusal here.')
})

test('keep both success maps and the named refusal, dropping only the unused second binding', async () => {
  const source = cases.refused.replace('-> @verifier:verify', '$draft -> { patch: .patch, comment: .comment } -> @verifier:verify')
    .replace('-> { commentId:', '$decision -> { commentId:')
    .replace('reason: $proposal.patch', 'reason: $draft.patch')
  assert.equal(check(source).report.hint, 'Use $decision.reason from the refusal here.' + removal('$draft'))
  await verify(source.replace('$draft ->', '->').replace('reason: $draft.patch', 'reason: $decision.reason'))
})

test('multiple refusal maps still get no guessed replacement read', () => {
  const source = direct.replace('-> { commentId:', '-> { reason: .reason } -> { commentId:')
  assert.equal(check(source).report.hint,
    'Use a field from the previous mapping or a name already bound on this refusal path.' + removal('$proposal'))
})
