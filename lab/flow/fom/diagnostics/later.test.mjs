import test from 'node:test'
import assert from 'node:assert/strict'
import { cases } from './cases.mjs'
import { check } from './report.ts'
import { verify } from './outcome.mjs'

const target = '-> { commentId: $comment.id, reason: $proposal.patch }'
const previous = 'Use a field from the previous mapping or a name already bound on this refusal path.'

test('the first map still reads the refusal, not a previous map or the final call input', async () => {
  const text = cases.refused.replace(target,
    '-> { reason: $proposal.patch }\n    -> { commentId: $comment.id, reason: .reason }')
  assert.equal(check(text).report.hint, 'Use a field from the refusal or a name bound before the call.')
  await verify(text.replace('reason: $proposal.patch', 'reason: .reason'))
  const named = text.replace('-> { reason:', '$decision -> { reason:')
  assert.equal(check(named).report.hint, 'Read a field from the refusal through $decision.')
  await verify(named.replace('reason: $proposal.patch', 'reason: $decision.reason'))
})

for (const alias of ['$details', '$decision']) {
  test(`read through ${alias} if it would otherwise go unused`, async () => {
    const text = cases.refused.replace('-> { commentId:',
      `-> { why: .reason, id: $comment.id }\n    ${alias} -> { commentId:`)
    assert.equal(check(text).report.hint, `Read a field from the previous mapping through ${alias}.`)
    const used = text.replace('commentId: $comment.id', `commentId: ${alias}.id`)
    assert.equal(check(used).report.hint, previous)
    assert.throws(() => check(text.replace('reason: $proposal.patch', 'reason: .why')),
      { message: `Unused name ${alias}` })
    await verify(text.replace('reason: $proposal.patch', `reason: ${alias}.why`))
  })
}

for (const [prefix, field] of [
  ['-> { why: .reason }', '.why'],
  ['-> { cause: .reason } -> { why: .cause }', '.why'],
  ['$decision -> { id: $comment.id }', '$decision.reason'],
]) {
  test(`a read after ${prefix} has the last mapping and the names still in scope`, async () => {
    const text = cases.refused.replace(target, `${prefix}\n    ${target}`)
    const { report } = check(text)
    assert.equal(report.code, 'fabsh/unavailable-value')
    assert.equal(report.hint, previous)
    const repair = value => text.replace('reason: $proposal.patch', `reason: ${value}`)
    assert.throws(() => check(repair('.reason')), /Unknown field \.reason/)
    await verify(repair(field))
  })
}
