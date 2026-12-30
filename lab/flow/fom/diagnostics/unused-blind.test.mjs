import test from 'node:test'
import assert from 'node:assert/strict'
import { cases } from './cases.mjs'
import { check } from './report.ts'
import { verify } from './outcome.mjs'

const mapped = '{ patch: $proposal.patch, comment: .comment } -> '
const forward = '{ patch: .patch, comment: .comment } -> '
const removal = /\b(?:remove|drop)\b/i
const reason = /\.reason\b/

for (const [label, alias, work] of [
  ['direct call', '$proposal', ''],
  ['two mappings', '$draft', forward + forward],
]) {
  test(`refusal repair also drops the unused ${alias} before ${label}`, async () => {
    const text = cases.refused.replace(mapped, work).replaceAll('$proposal', alias)
    const { hint } = check(text).report
    assert.match(hint, reason)
    assert.match(hint, removal)
    assert.ok(hint.includes(alias), hint)

    const readFixed = text.replace(`reason: ${alias}.patch`, 'reason: .reason')
    assert.throws(() => check(readFixed), error => error.message.includes(`Unused name ${alias}`))
    await verify(readFixed.replace(`${alias} ->`, '->'))
  })
}

test('a success read in the first or a later mapping keeps the binding', () => {
  for (const text of [cases.refused, cases.refused.replace(mapped, forward + mapped)]) {
    const { hint } = check(text).report
    assert.match(hint, reason)
    assert.doesNotMatch(hint, removal)
  }
})
