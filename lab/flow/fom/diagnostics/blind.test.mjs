import test from 'node:test'
import assert from 'node:assert/strict'
import { check } from './subject.mjs'

// Mark the expected tokens while building the fixture, not by searching for a
// name that may also occur in a successful read or a longer identifier.
function overnight({ input = 'comment', binding = 'proposal', missing, site = 'reason',
                     indent = '  ', gap = '', pad = '' } = {}) {
  const read = `!$${missing}.patch`
  const firstMap = site === 'early' ? ` -> { comment: ${read} }` : ''
  const success = binding === null ? '        ' :
    `~$${binding} -> { patch: $${binding}.patch, comment: .comment }`
  const id = site === 'id' ? read : `$${input}.id`
  const reason = missing && site === 'reason' ? read : '.reason'
  const marked = `from . use feedback, repair, checks

feedback as pr
repair as repair
checks as verifier

on @pr#commented (
${indent}$${input}${firstMap} -> @repair:propose
${gap}${indent}${success} -> @verifier:verify

${gap}${indent}^on NeedsDecision (
${indent}${indent}-> { commentId: ${pad}${id}, reason: ${pad}${reason} }
${indent}${indent}-> @pr:flag
${indent})
)`
  const clean = s => s.replace(/[!~^]/g, '')
  function at(marker) {
    const parts = marked.split(marker)
    assert.equal(parts.length, 2, `fixture must mark ${marker} exactly once`)
    const lines = clean(parts[0]).split('\n')
    return { _tag: 'repo', path: 'overnight.fab', line: lines.length, column: lines.at(-1).length + 1 }
  }
  return { text: clean(marked), at }
}

function nonblank(value) {
  assert.equal(typeof value, 'string')
  assert.match(value, /\S/)
}

function invalid(title, code, options) {
  test(title, () => {
    const { text, at } = overnight(options)
    const result = check(text)
    assert.equal(result.kind, 'invalid')
    const { report } = result
    assert.ok(report && typeof report === 'object' && !Array.isArray(report))
    assert.ok([Object.prototype, null].includes(Object.getPrototypeOf(report)))
    assert.equal(report.code, code)
    assert.equal(report.severity, 'error')
    assert.deepEqual(report.location, at('!'))
    nonblank(report.message)
    assert.match(report.message, new RegExp(`\\$${options.missing}(?![a-zA-Z0-9_])`))
    nonblank(report.hint)
    if (code === 'fabsh/unknown-name') {
      assert.ok(!('relatedLocations' in report))
      return
    }
    const related = report.relatedLocations
    assert.ok(related && typeof related === 'object' && !Array.isArray(related))
    for (const [key, marker] of [['declaration', '~'], ['errorHandler', '^']]) {
      const entry = related[key]
      assert.ok(entry && typeof entry === 'object' && !Array.isArray(entry), key)
      assert.deepEqual(entry.location, at(marker), key)
      nonblank(entry.message)
    }
  })
}

const shifted = { indent: '       ', gap: '\n\n', pad: '     ' }
const swapped = { input: 'proposal', binding: 'comment' }
const long = { input: 'incomingcomment', binding: 'suggestedrepair', ...shifted }
for (const [title, options] of [
  ['original', {}], ['renamed and reformatted', long], ['swapped aliases', swapped],
]) {
  test(`${title}: success reads its binding; refusal uses input and .reason`, () => {
    assert.deepEqual(check(overnight(options).text), { kind: 'valid' })
  })
}

const unavailable = 'fabsh/unavailable-value'
invalid('refusal cannot read the success patch', unavailable, { missing: 'proposal' })
invalid('shifted declaration, handler and read', unavailable, { ...long, missing: long.binding })
invalid('scope follows the binding, not the spelling', unavailable, { ...swapped, missing: 'comment' })
invalid('first map field reads a success value', unavailable, { site: 'id', missing: 'proposal' })
invalid('success name is a prefix of the input', unavailable, {
  ...shifted, input: 'commentary', binding: 'comment', missing: 'comment', site: 'id',
})

const unknown = 'fabsh/unknown-name'
invalid('same patch read without a success binding', unknown, { binding: null, missing: 'proposal' })
invalid('renamed patch read without a binding', unknown, { ...long, binding: null, missing: long.binding })
invalid('a different success binding proves nothing', unknown, { missing: 'suggestion' })
invalid('missing name extends a bound name', unknown, { ...shifted, missing: 'proposals' })
invalid('missing name is a prefix of a bound name', unknown, { binding: 'proposals', missing: 'proposal' })
invalid('missing name resembles the input', unknown, { site: 'id', missing: 'comments' })
invalid('earlier map cannot use a later binding', unknown, { site: 'early', missing: 'proposal' })
invalid('renamed forward read is not a skipped success', unknown, {
  ...long, site: 'early', missing: long.binding,
})
