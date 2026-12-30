import assert from 'node:assert/strict'
import test from 'node:test'
import { compile } from './compile.ts'
import { catalog } from './overnight.ts'
import { run } from './flow.ts'

// An edited file must neither retarget an earlier reading nor reuse its destination.
test('two valid verifiers, same verdict: run the edited route, then the original', async () => {
  const programs = { ...catalog, second: catalog.checks }
  const text = `on @pr#commented (
    -> @repair:propose
    -> @checks:verify
    on NeedsDecision -> @pr:flag
  )`
  const first = compile(text, programs)
  const edit = compile(text.replace('@checks:', '@second:'), programs)
  assert.deepEqual(first.then, ['checks', 'verify'])
  const comment = { id: '007', revision: 'A', body: 'extra fields', url: 'review' }
  const proposal = { comment, patch: 'compare whole values' }
  const trace = []
  const io = {
    identify: alias => `book:${alias}`,
    load() {}, save() {}, lookup: () => assert.fail('unexpected recovery'),
    async send({ target, notebook, input }) {
      if (target[0] === 'repair') return { kind: 'success', value: proposal }
      trace.push(structuredClone({ target, notebook, input }))
      return { kind: 'success', value: { comment, verdict: 'verified', evidence: 'checked' } }
    },
  }
  const expected = []
  for (const [route, alias] of [[edit, 'second'], [first, 'checks']]) {
    const event = { id: alias, source: ['pr', 'commented'], data: comment }
    assert.equal(await run(route, programs, event, io), 'done')
    expected.push({ target: [alias, 'verify'], notebook: `book:${alias}`, input: proposal })
    assert.deepEqual(trace, expected)
  }
})
