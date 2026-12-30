import assert from 'node:assert/strict'
import test from 'node:test'
import { check } from './subject.mjs'
import { cases } from './cases.mjs'

// Both independent suites accepted nonblank but misleading advice. Only this
// particular refusal-to-flag mapping has a known, working replacement.
for (const [name, text] of Object.entries(cases)) {
  test(`${name}: point to the actual refusal field, not another compatible string`, () => {
    const result = check(text)
    assert.equal(result.kind, 'invalid')
    // Keep this tested piece of advice under review. Even a warning *against*
    // .reason contains the right token. No consumer parses the English.
    assert.equal(result.report.hint, 'Use .reason from the refusal here.')
    const other = text.replace('commentId: $comment.id, reason: $proposal.patch',
      'commentId: $proposal.patch, reason: .reason')
    const differentField = check(other)
    assert.equal(differentField.kind, 'invalid')
    assert.doesNotMatch(differentField.report.hint, /\.reason\b/)
  })

  test(`${name}: keep a named refusal in use after the correction`, () => {
    const named = text.replace('-> { commentId:', '$decision -> { commentId:')
    const result = check(named)
    assert.equal(result.kind, 'invalid')
    assert.equal(result.report.hint, 'Use $decision.reason from the refusal here.')
    assert.equal(check(named.replace('reason: $proposal.patch', 'reason: $decision.reason')).kind, 'valid')
  })
}
