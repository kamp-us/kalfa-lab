import assert from 'node:assert/strict'
import test from 'node:test'
import { hint, read } from '@kalfa/fabsh'

const file = {path:'draft.fab',revision:'007'}
const next = 'on @files#scanned -> @right:review'
const replace = (text, {start,end}, edit) => text.slice(0,start) + edit + text.slice(end)

test('replace an event without erasing the instance, separator or next statement', () => {
  for (const [entry,template] of [
    ['script','// 🎧\r\non @my-ci#EVENT -> @log:write'],
    ['script','events saved @my-ci#EVENT'],
    ['prompt','disconnect @my-ci#EVENT -> @log:write'],
  ]) {
    for (const event of ['','sav','saved']) {
      const text = template.replace('EVENT',event)
      const start = template.indexOf('EVENT')
      const slot = hint(text,entry,start + Math.min(2,event.length),file)
      assert.equal(slot.actor,'my-ci')
      assert.equal(slot.expected,'event')
      assert.deepEqual(slot.range,{start,end:start+event.length,source:file})
      const edited = replace(text,slot.range,'saved')
      assert.equal(edited,template.replace('EVENT','saved'))
      assert.deepEqual(read(edited,entry,file).faults,[])
    }
  }
})

test('the same dashed event can be emitted, forwarded and handled', () => {
  const text = `events tests-done! { sha }
on @repo#push -> #tests-done!
events tests-done @build#tests-done
on @build#tests-done -> @ci:notify`
  const {nodes,faults} = read(text,'script')
  assert.deepEqual(faults,[])
  assert.deepEqual([nodes[0].name,nodes[1].first.emit.name,nodes[2].event,nodes[3].when[1]],
    Array(4).fill('tests-done'))
  assert.ok(read('events tests-done @build#other','script').faults.length)
  assert.ok(read('events -bad @build#-bad','script').faults.length)
})

test('a question waiting for its destination is not an extra action', () => {
  const text = 'on @right#asks -> ? ->'
  for (const suffix of ['',`\r\n${next}`]) {
    const input = text + suffix
    const slot = hint(input,'script',text.length,file)
    assert.equal(slot.expected,'actor')
    assert.deepEqual(slot.range,{start:text.length,end:text.length,source:file})
    assert.deepEqual(read(replace(input,slot.range,' @right:answer'),'script').faults,[])
  }
  assert.equal(read(text+' { id: .id } -> @right:answer','script').faults[0].code,'invalid-question')
})

test('after an arrow the cursor can offer an actor without swallowing a line break', () => {
  for (const body of ['->','-> ? ->','-> { id: .id } ->','-> @a:b on Busy ( ->']) {
    const prefix = `on @a#b ( ${body}`
    const close = body.includes('Busy') ? ') )' : ')'
    const text = `${prefix}  \r\n  @c:d ${close}`
    for (let pos=prefix.length; pos<=prefix.length+2; pos++) {
      const slot = hint(text,'script',pos,file)
      assert.equal(slot.expected,'actor',prefix)
      assert.deepEqual(slot.range,{start:pos,end:pos,source:file})
    }
    assert.deepEqual(read(text,'script').faults,[])
  }
})

test('forwarding ends at the missing recipient unless a grouped signature continues', () => {
  const prefix = 'operations resolve'
  for (const suffix of ['',`\n${next}`,`\r\n// note\r\n${next}`]) {
    const text=prefix+suffix
    const draft=read(text,'script',file)
    assert.deepEqual(draft.faults.map(f=>f.expected),['actor'])
    const slot=hint(text,'script',prefix.length,file)
    assert.equal(slot.expected,'actor')
    assert.deepEqual(slot.range,{start:prefix.length,end:prefix.length,source:file})
    assert.deepEqual(draft.nodes.map(n=>n._tag),suffix ? ['handler'] : [])
    assert.deepEqual(read(replace(text,slot.range,' @right:answer'),'script').faults,[])
  }
  for (const signature of ['\n --id\n (','\n (']) {
    const {nodes,faults}=read(prefix+signature+' -> @right:answer )','script')
    assert.deepEqual(faults,[])
    assert.equal(nodes[0]._tag,'operation')
  }
})

test('recover at the next statement, not each remaining line of a broken group', () => {
  const broken = `on @repo#pushed (
  -> { commit: .bad.more }
  -> @ci:run
  -> @repo:report
  on Busy (
    -> @repo:flag
  )`
  for (const end of ['\n)','']) {
    for (const neighbor of [next,'on @next#event ( -> @a:b )','worker --id 4 as tool','operations submit @ci:run','on as service','@ci: passed -> @reviewer.check']) {
      const text = `${broken}${end}\n${neighbor}`
      const {nodes,faults} = read(text,'script',file)
      assert.deepEqual(faults.map(f=>f.code),['field'],text)
      assert.equal(text.slice(faults[0].range.start,faults[0].range.end),'.bad.more')
      assert.deepEqual(nodes.map(n=>text.slice(n.range.start,n.range.end)),[neighbor])
    }
  }
  const twice = read(`${broken}\n)\n${broken}\n)\n${next}`,'script')
  assert.deepEqual(twice.faults.map(f=>f.code),['field','field'])
  assert.equal(twice.nodes.length,1)
})

test('the disconnect repair names the form the prompt can remove', () => {
  const [fault] = read('disconnect @mine','prompt').faults
  const example = fault.explanation.match(/disconnect @\S+#\S+ -> @\S+:\w+/)?.[0]
  assert.ok(example,fault.explanation)
  assert.equal(read(example,'prompt').nodes[0]._tag,'disconnectHandler')
  assert.equal(read('disconnect @ci: passed -> @reviewer.check','prompt').nodes[0]._tag,'disconnect')
})
