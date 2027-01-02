import { test } from 'node:test'
import assert from 'node:assert/strict'
import { read } from '@kalfa/fabsh'

for (const entry of ['exec','prompt']) {
  test(`${entry}: output and event references are distinct from operations and script edges`, () => {
    const actor = {text:'mix-2',range:{start:2,end:8}}
    for (const [_tag,mark,key] of [['output','.','output'],['eventReference','#','event']]) {
      const text = `  @mix-2${mark}items`
      const result = read(text,entry)
      assert.deepEqual(result.faults,[])
      assert.deepEqual(result.nodes,[{_tag,actor,[key]:{text:'items',range:{start:9,end:14}},range:{start:2,end:14}}])
      assert.ok(read(text,'script').faults.length)
      for (const bad of [`@mix-2 ${mark}items`,`@mix-2${mark} items`,`${text} --x x`,`${text}.other`]) {
        assert.ok(read(bad,entry).faults.length,bad)
      }
    }
    assert.equal(read('@mix-2:items',entry).nodes[0]._tag,'input')
    assert.equal(read('@mix-2: items -> @today.receive',entry).nodes[0]._tag,'edge')
  })
}
