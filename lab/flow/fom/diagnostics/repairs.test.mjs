import test from 'node:test'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { cases } from './cases.mjs'
import { verify } from './outcome.mjs'
import { check } from './report.ts'

// Replay each distinct first submission, including the ones that failed.
const attempt = name => readFileSync(new URL(`./attempts/${name}.fab`, import.meta.url), 'utf8')

test('old message: inventing a binding and changing the good read both leave the broken read', () => {
  const later = attempt('bind').replace(' as $proposal', '').replace('@verifier:verify', '@verifier:verify as $proposal')
  for (const [text,line,column] of [[attempt('bind'),8,31],[later,9,32]]) {
    const failure = check(text)
    assert.equal(failure.kind,'invalid')
    assert.equal(failure.report.code,'fabsh/invalid-script')
    assert.match(failure.report.message,/Unexpected as after a call.*\$name before the next -> on the success path/)
    assert.deepEqual(failure.report.location,{_tag:'repo',path:'overnight.fab',line,column})
  }
  const mistaken = check(attempt('success'))
  assert.equal(mistaken.kind, 'invalid')
  assert.equal(mistaken.report.code, 'fabsh/unavailable-value')
  assert.equal(mistaken.report.location.line, 12)
})

for (const [name, source] of Object.entries(cases)) {
  test(`${name}: replay the submitted correction through both receivers`, async () => {
    const text = attempt(name)
    assert.equal(text, source.replace('reason: $proposal.patch', 'reason: .reason'))
    assert.equal(check(text).kind, 'valid')
    await verify(text)
  })
}

test('the fresh reader kept the named refusal in use after the hint changed', async () => {
  const text = attempt('named')
  const source = cases.refused.replace('-> { commentId:', '$decision -> { commentId:')
  assert.equal(text, source.replace('reason: $proposal.patch', 'reason: $decision.reason'))
  assert.throws(() => check(source.replace('reason: $proposal.patch', 'reason: .reason')), /Unused name \$decision/)
  await verify(text)
})

test('a later handler binding does not make the name available at an earlier read', async () => {
  const later = cases.refused.replace('-> @pr:flag',
    '$proposal -> { commentId: $proposal.commentId, reason: .reason } -> @pr:flag')
  const result = check(later)
  assert.equal(result.kind, 'invalid')
  assert.equal(result.report.location.line, 12)
  assert.equal(result.report.relatedLocations.declaration.location.line, 9)
  await verify(later.replace('reason: $proposal.patch', 'reason: .reason'))
})

test('a legal change of recipient is not a repair of these scripts', async () => {
  const fixed = attempt('absent').replace('feedback as pr', 'feedback as pr\nfeedback as other')
  await verify(fixed.replaceAll('@pr', '@other'))
  for (const site of ['@pr:flag', '@pr#commented']) {
    const split = fixed.replace(site, site.replace('pr', 'other'))
    assert.equal(check(split).kind, 'valid')
    await assert.rejects(verify(split), { code: 'ERR_ASSERTION', message: /wrong Feedback notebook/ })
  }
})

test('the receiver accepts a renamed input and rejects two wrong but type-correct edits', async () => {
  const fixed = attempt('refused')
  await verify(fixed.replaceAll('$comment', '$incoming'))
  for (const wrong of [fixed.replace('$comment.id', '$comment.revision'), fixed.replace('.reason', '$comment.body')]) {
    assert.equal(check(wrong).kind, 'valid')
    await assert.rejects(verify(wrong), error => {
      assert.equal(error.code, 'ERR_ASSERTION')
      const [receiver, flag] = error.actual.at(-1)
      assert.equal(receiver, 'received')
      assert.notDeepEqual(flag, error.expected.at(-1)[1])
      return true
    })
  }
})
