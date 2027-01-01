import assert from 'node:assert/strict'
import test from 'node:test'
import { hint, read } from '@kalfa/fabsh'

const call = '@mine:save --text "lower kick"'
const handle = { path: 'room', revision: '007' }
const span = (start, end) => ({ start, end, source: handle })

for (const entry of ['prompt', 'exec']) {
  test(`${entry}: a compact call keeps the original input tree and source locations`, () => {
    const legacy = read(call.replace(':', ' '), entry, handle)
    const result = read(call, entry, handle)
    assert.deepEqual(result.faults, [])
    assert.deepEqual(result.nodes, legacy.nodes)
    assert.deepEqual(result.normalized, [{
      _tag: 'input', actor: { text: 'mine', range: span(0, 5) },
      input: { text: 'save', range: span(6, 10) },
      args: [{
        name: { text: 'text', range: span(11, 17) },
        value: { _tag: 'quoted', text: 'lower kick', range: span(18, 30) },
      }],
      range: span(0, 30),
    }])
    assert.equal(result.tokens.map(t => t.raw).join(''), call)
    assert.deepEqual(hint(call, entry, 8, handle), {
      expected: 'input', actor: 'mine', range: span(6, 10),
    })
    const noArgs = read('@other:status', entry)
    assert.deepEqual(noArgs.faults, [])
    assert.equal(noArgs.nodes[0]._tag, 'input')
    assert.deepEqual(noArgs.nodes[0].args, [])
  })

  test(`${entry}: only the actual gap around a call colon is marked, even after moving it`, () => {
    for (const prefix of ['@mine', '  @somewhere']) {
      const end = prefix.length
      for (const [separator, range] of [[' :', span(end, end + 1)], [':\t  ', span(end + 1, end + 4)]]) {
        const source = `${prefix}${separator}save --text "lower kick"`
        const result = read(source, entry, handle)
        assert.deepEqual(result.nodes, [])
        assert.deepEqual(result.normalized, [])
        assert.deepEqual(result.faults.map(f => f.code), ['gap'])
        assert.deepEqual(result.faults[0].range, range)
        assert.deepEqual(hint(source, entry, range.start, handle).refusal, result.faults[0])
      }
    }
  })

  test(`${entry}: arrows still select edges and incomplete edges keep their hints`, () => {
    for (const separator of [':', ': ', ' :', ' : ']) {
      const head = `@mine${separator}save`
      const source = `${head} -> @today.heard`
      const result = read(source, entry)
      assert.deepEqual(result.faults, [])
      assert.equal(result.nodes[0]._tag, 'edge')
      assert.equal(hint(source, entry, head.length - 1).expected, 'event')
      if (separator !== ':') assert.equal(read(head, entry).faults[0].expected, '->')
    }
    assert.equal(hint('@mine:', entry, 6).expected, 'event')
    const broken = '@mine:save --text\n@other:status'
    const result = read(broken, entry)
    assert.deepEqual(result.faults.map(f => f.code), ['missing-value', 'newline'])
    assert.deepEqual(result.faults[0].related, [{ start: 11, end: 17 }])
    assert.deepEqual(result.nodes.map(n => n.input.text), ['status'])
  })
}

test('script colons still require edges and the next line recovers', () => {
  const result = read(`${call}\n@mine:status\n@mine save`, 'script')
  assert.deepEqual(result.faults.map(f => f.expected), ['->', '->'])
  assert.deepEqual(result.nodes.map(n => n.input.text), ['save'])
})
