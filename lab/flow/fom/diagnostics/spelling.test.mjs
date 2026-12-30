import test from 'node:test'
import assert from 'node:assert/strict'
import { cases } from './cases.mjs'
import { check } from './report.ts'

const spelling = 'Check the spelling or bind the name before this read on the same path.'

test('a visible field could indicate a typo, not a request for a different value', () => {
  for (const [alias, misspelled] of [['$comment', '$commment'], ['$incoming', '$incomng']]) {
    const source = cases.absent.replaceAll('$comment', alias)
    const typo = source.replace('$proposal.patch', `${misspelled}.body`)
    const { report } = check(typo)
    assert.equal(report.code, 'fabsh/unknown-name')
    assert.equal(report.hint, spelling)
    assert.equal(check(source.replace('$proposal.patch', '.reason')).kind, 'valid')
    assert.equal(check(source.replace('$proposal.patch', `${alias}.body`)).kind, 'valid')
  }
})

test('a named mapping can own the field, but a sibling success mapping cannot offer it', () => {
  const mapped = cases.absent.replace('$comment -> @repair:propose',
    '-> { id: .id, url: .url, revision: .revision, body: .body } $request -> @repair:propose')
    .replace('$comment.id', '$request.id')
  const typo = mapped.replace('$proposal.patch', '$requst.body')
  assert.equal(check(typo).report.hint, spelling)
  assert.equal(check(typo.replace('$requst.body', '$request.body')).kind, 'valid')
  const sibling = cases.refused.replace('reason: $proposal.patch', 'reason: $proposall.patch')
  assert.equal(check(sibling).report.hint, 'Use .reason from the refusal here.')
})
