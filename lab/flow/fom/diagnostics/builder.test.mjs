import test from 'node:test'
import assert from 'node:assert/strict'
import { check } from './subject.mjs'

const valid = `from . use feedback, repair, checks

feedback as pr
repair as repair
checks as verifier

on @pr#commented (
  $comment -> @repair:propose
  $proposal -> { patch: $proposal.patch, comment: .comment } -> @verifier:verify

  on NeedsDecision (
    -> { commentId: $comment.id, reason: .reason }
    -> @pr:flag
  )
)
`
const success = '$proposal -> { patch: $proposal.patch, comment: .comment } -> @verifier:verify'
const direct = '         -> @verifier:verify'
const refusal = '-> { commentId: $comment.id, reason: .reason }'
const bad = valid.replace('.reason', '§$proposal.patch')
const skipped = bad.replace(success, '†' + success).replace('on NeedsDecision', '‡on NeedsDecision')
const absent = bad.replace(success, direct)

// The annotated source fixes the intended tokens even with identical reads or comment decoys.
const clean = text => text.replace(/[§†‡]/g, '')
function at(text, marker) {
  const lines = clean(text.slice(0, text.indexOf(marker))).split(/\r\n?|\n/)
  return { _tag: 'repo', path: 'overnight.fab', line: lines.length, column: lines.at(-1).length + 1 }
}
function nonblank(value) {
  assert.equal(typeof value, 'string')
  assert.match(value, /\S/)
}
function invalid(title, source) {
  test(title, () => {
    const result = check(clean(source))
    assert.equal(result?.kind, 'invalid')
    const r = result.report
    assert.ok(r && typeof r === 'object' && !Array.isArray(r))
    const unavailable = source.includes('†')
    assert.equal(r.code, unavailable ? 'fabsh/unavailable-value' : 'fabsh/unknown-name')
    assert.equal(r.severity, 'error')
    assert.deepEqual(r.location, at(source, '§'))
    nonblank(r.message)
    nonblank(r.hint)
    const alias = source.match(/§\$(\w+)/)[1]
    assert.match(r.message, new RegExp(`\\$${alias}\\b`))
    if (!unavailable) {
      assert.ok(!('relatedLocations' in r))
      return
    }
    const roles = r.relatedLocations
    assert.ok(roles && !Array.isArray(roles))
    assert.deepEqual(Object.keys(roles).sort(), ['declaration', 'errorHandler'])
    for (const [key, marker] of [['declaration', '†'], ['errorHandler', '‡']]) {
      const role = roles[key]
      assert.ok(role && !Array.isArray(role))
      assert.deepEqual(Object.keys(role).sort(), ['location', 'message'])
      assert.deepEqual(role.location, at(source, marker))
      nonblank(role.message)
    }
  })
}
function accepted(title, text) {
  test(title, () => assert.deepEqual(check(text), { kind: 'valid' }))
}

accepted('corrected handler uses shared comment and refusal reason', valid)
accepted('direct success', valid.replace(success, direct))
accepted('a parallel local binding can reuse the success spelling', valid.replace(refusal,
  '$proposal -> { commentId: $comment.id, reason: $proposal.reason }'))
accepted('both paths can use the input binding', valid.replace('.reason', '$comment.body'))
invalid('read of success-only value in refusal', skipped)
invalid('same read with no binding', absent)
invalid('renamed declarations, references and programs', skipped.replaceAll('$proposal', '$Plan_B2')
  .replaceAll('$comment', '$note1').replaceAll('verifier', 'inspect'))
invalid('case-sensitive spelling is not a success declaration', bad.replace('§$proposal', '§$Proposal'))
invalid('longer binding is not a matching prefix', bad.replace(success, success.replaceAll('$proposal', '$proposal2')))
invalid('a distinct unknown name alongside a bound success alias', bad.replace('§$proposal', '§$ghost_3'))
invalid('comments cannot create evidence', absent.replace(direct, '// $proposal -> @verifier:verify\n' + direct))
invalid('count original lines and tabs, ignore decoys and UTF-16 comment text', skipped
  .replace('feedback as pr', '\n\nfeedback as pr')
  .replace('  †', '\t// 🧪 $proposal -> on NeedsDecision\n\t\t†')
  .replace('  ‡on NeedsDecision', '\t ‡on\t NeedsDecision')
  .replace('reason: §', 'reason:\n\t   §').replaceAll('\n', '\r\n'))
invalid('single-line handler with repeated names', skipped.replace(/on @pr[^]*$/, s => s.replace(/\s+/g, ' ')))
invalid('the second success map binds the missing value', skipped.replace('†$proposal',
  '$raw -> { patch: $raw.patch, comment: .comment }\n       †$proposal'))
invalid('a success call also binds a value', bad.replace(success, '†$proposal -> @verifier:verify')
  .replace('on NeedsDecision', '‡on NeedsDecision'))
invalid('the first bad read wins over another identical read', skipped.replace('-> { commentId:',
  '-> { why: §$proposal.patch }\n    -> { commentId:').replace('reason: §', 'reason: '))
invalid('a later refusal map still skips success', skipped.replace('-> { commentId:',
  '-> { why: .reason }\n    -> { commentId:'))
invalid('earlier success map cannot read a later success binding', valid.replace(success,
  '-> { patch: §$proposal.patch, comment: .comment }\n  ' + success))
invalid('earlier refusal map cannot read a later refusal binding', absent.replace('-> @pr:flag',
  '$proposal -> { reason: $proposal.reason, commentId: .commentId } -> @pr:flag'))
invalid('success cannot read a refusal-only name', valid.replace('$proposal.patch', '§$denied.reason')
  .replace(refusal, '$denied -> { commentId: $comment.id, reason: $denied.reason }'))
invalid('an input map precedes both branches', valid.replace('$comment -> @repair:propose',
  '$comment -> { id: .id, url: .url, revision: .revision, body: §$proposal.patch } -> @repair:propose'))
