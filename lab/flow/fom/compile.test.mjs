import test from 'node:test'
import assert from 'node:assert/strict'
import { Schema } from 'effect'
import { AST } from '@kalfa/fabsh'
import { Checks, GitHub } from './ci/pull-request.mjs'
import { compileHandler } from './compile.ts'

// Start after parsing. Neither a source string nor a running room is needed.
const catalog = { repo: GitHub, ci: Checks, other: Checks }
function pushed(recipient) {
  return AST.Node.cases.handler.make({
    when: ['repo','pushed'], range: {start:0,end:84},
    first: {
      maps: [{fields:[{name:'commit',field:'sha',offset:34}]}],
      call: {target:[recipient,'run'],offset:46},
    },
    success: [{maps:[],call:{target:['repo','report'],offset:60}}],
  })
}

test('a compiler resolves the named recipient, not the first matching declaration', () => {
  for (const recipient of ['ci','other','ci']) {
    const node = pushed(recipient)
    assert.ok(Schema.is(AST.Node)(node))
    const {input,chain:{steps}} = compileHandler(node,catalog)
    assert.deepEqual(steps.map(step => step.kind), ['map','call','call'])
    assert.deepEqual(steps[0].fields.commit,{source:input.id,field:'sha'})
    assert.deepEqual(steps[1].operation,{binding:recipient,operation:'run'})
    assert.deepEqual(steps[2].operation,{binding:'repo',operation:'report'})
  }
  assert.throws(() => compileHandler(pushed('missing'),catalog),/missing/)
})
