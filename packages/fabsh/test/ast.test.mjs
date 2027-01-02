import assert from 'node:assert/strict'
import test from 'node:test'
import { hint, read } from '@kalfa/fabsh'

const current = {path:'decision.fab', revision:'007'}
const next = 'on @files#scanned -> @right:review'

test('ask the grammar about the same operation before, during and after deletion', () => {
  const source = '// 🎚️\r\non @right#asks -> ? -> @right:answer'
  const file = {...current}
  const start = source.lastIndexOf('answer')
  const slot = hint(source, 'script', start + 3, file)
  const blank = source.slice(0, start)
  const fault = read(blank, 'script', file).faults[0]
  const missing = hint(blank, 'script', start, file)
  file.revision = '7'
  assert.deepEqual(slot, {expected:'operation', actor:'right', range:{start,end:start+6,source:current}})
  assert.deepEqual(missing.refusal, fault)
  assert.deepEqual(fault.range, {start,end:start,source:current})
  assert.equal(missing.actor, 'right')
  assert.equal(missing.expected, 'operation')
  assert.deepEqual(read(source, 'script', file).nodes[0].call.target, ['right','answer'])
  assert.equal(hint('on @a#','script',6).actor,'a')
  const gap = 'on @a#b -> {k: } -> @c:d'
  assert.equal(hint(gap,'script',gap.indexOf('}')).expected,'field read')
})

test('a missing close leaves the next handler or start available for editing', () => {
  for (const broken of ['on @a#b (\n -> @c:d', 'operations run ( -> @c:d', 'on @a#b ( -> ? -> @c:d']) {
    for (const neighbor of [next,'checks as ci']) {
      const text = `${broken}\r\n${neighbor}`
      const {nodes,faults} = read(text,'script',current)
      assert.ok(faults.length)
      assert.equal(nodes.length,1)
      const {start,end} = nodes[0].range
      assert.equal(text.slice(start,end),neighbor)
    }
  }
})

test('contextual keywords still start Programs; grouped declarations can span lines', () => {
  for (const word of ['on','operations','events']) {
    for (const suffix of ['',' as pr',' --id 4 as pr']) {
      const {nodes,faults} = read(`${word}${suffix}\nchecks as ci`, 'script')
      assert.deepEqual(faults,[])
      assert.deepEqual(nodes.map(node => node.program.text),[word,'checks'])
    }
  }
  assert.equal(read('operations\nverify --commit ( -> @ci:run )','script').nodes[0]._tag,'operation')
  const starts = read('operations\nworker --job one as w','script')
  assert.deepEqual(starts.faults,[])
  assert.deepEqual(starts.nodes.map(node => node.program.text),['operations','worker'])
})

test('one alias spelling for events, calls and outputs', () => {
  const source = 'on @my-ci#done -> { status: @my-ci.status } -> @my-ci:report'
  const {nodes:[node],faults} = read(source,'script')
  assert.deepEqual(faults,[])
  assert.equal(node.when[0],'my-ci')
  assert.equal(node.first.maps[0].fields[0].outputBinding,'my-ci')
  assert.equal(node.first.call.target[0],'my-ci')
})

test('a grouped emission may follow a line break without turning into a post', () => {
  for (const gap of [' ', '\r\n\r\n  ', '\n // destination\n ']) {
    const source = `on @job#done ( ->${gap}#reviewed!)\n#reviewed!`
    const {nodes,faults} = read(source,'script')
    assert.deepEqual(faults,[])
    assert.deepEqual(nodes[0].first.emit, {name:'reviewed',final:true,offset:source.indexOf('#reviewed')})
    assert.equal(nodes[1]._tag,'post')
  }
})

test('connections share the handler grammar; only scripts declare questions', () => {
  const text = 'on @mine#saved -> { text: .text } -> @inbox:notify'
  const script = read(text, 'script')
  for (const entry of ['prompt','exec']) {
    assert.deepEqual(read(text,entry),script)
    const remove = text.replace('on ','disconnect ')
    const node = read(remove,entry).nodes[0]
    assert.equal(node._tag,'disconnectHandler')
    assert.deepEqual(node.handler.first.call.target, ['inbox','notify'])
    assert.equal(hint(remove,entry,remove.length-1).actor,'inbox')
    assert.ok(read('on @mine#saved -> ? -> @inbox:notify',entry).faults.length)
  }
})
