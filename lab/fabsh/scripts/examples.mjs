import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Schema } from 'effect'
import { AST, Reading, read } from '@kalfa/fabsh'

// Exercise the actual public files from an installed package. No Lab compiler.
const root = process.argv[2]
const files = globSync('examples/**/*.fab', {cwd:root}).sort()
assert.ok(files.includes('examples/ci/programs/checks.fab'))
assert.ok(files.includes('examples/questions/decision.fab'))
const check = Schema.is(Reading, {onExcessProperty:'error'})
for (const path of files) {
  const text = readFileSync(join(root,path),'utf8')
  const draft = read(text,'script',{path})
  assert.deepEqual(draft.faults, [], path)
  assert.ok(check(draft), path)
  assert.ok(draft.nodes.some(AST.Node.isAnyOf(['handler','question','operation'])),path)
  assert.equal(draft.tokens.map(token => token.raw).join(''),text)
  console.log(path, draft.nodes.map(node => node._tag).join(' '))
}
