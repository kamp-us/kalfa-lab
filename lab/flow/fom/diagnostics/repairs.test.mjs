import test from 'node:test'
import assert from 'node:assert/strict'
import { cases } from './cases.mjs'
import { verify } from './outcome.mjs'
import { check } from './report.ts'

// The four distinct first submissions are fixed files, not improvements to a
// failed attempt. Two later readers independently produced identical files.
import { readFileSync } from 'node:fs'
const attempt = name => readFileSync(new URL(`./attempts/${name}.fab`, import.meta.url), 'utf8')

test('old message: inventing a binding and changing the good read both leave the broken read', () => {
  assert.throws(() => check(attempt('bind')), /Expected ->, got as/)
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
