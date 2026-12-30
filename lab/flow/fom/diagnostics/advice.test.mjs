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
    assert.match(result.report.hint, /(?:^|[^\w$])\.reason\b/)
    const other = text.replace('commentId: $comment.id, reason: $proposal.patch',
      'commentId: $proposal.patch, reason: .reason')
    const differentField = check(other)
    assert.equal(differentField.kind, 'invalid')
    assert.doesNotMatch(differentField.report.hint, /\.reason\b/)
  })
}
