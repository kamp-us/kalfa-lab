import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { observe, run } from './subject.mjs'
import { check } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { evidence } from './evidence.mjs'

const at = (line, column) => ({ _tag: 'repo', path: 'overnight.fab', line, column })
const original = process.env.TMPDIR
// A storage open would fail with ENOENT instead of returning the diagnostic.
process.env.TMPDIR = join(tmpdir(), 'unavailable', 'storage')
try {
  for (const [declaration, emission] of [['received!', 'received'], ['received', 'received!']]) {
    for (const [gap, line, column] of [['', 4, 6], ['\n   ', 5, 9]]) {
      const source = `events ${declaration} { commentId }\non @pr#commented\n  -> { commentId: .id }\n${gap}  -> #${emission}`
      await assert.rejects(run({ source, steps: [{ op: 'comment', id: '1', body: 'private' }] }), ({ diagnostic }) => {
        assert.equal(diagnostic.declared.code, 'fom/ending-mismatch')
        assert.deepEqual(diagnostic.fields.location, at(line, column))
        assert.deepEqual(diagnostic.fields.relatedLocations.declaration.location, at(1, 8))
        console.log(diagnostic.declared.code, diagnostic.fields)
        return true
      })
    }
  }
} finally {
  if (original === undefined) delete process.env.TMPDIR
  else process.env.TMPDIR = original
}

for (const suite of [check, blind]) {
  await suite(async input => {
    const rows = await observe(input)
    evidence(input, rows)
    return rows.map(row => row.snapshot)
  })
}
console.log('Endings: builder, blind and per-step dispatch checks passed')
