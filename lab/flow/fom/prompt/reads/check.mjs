import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { log, emissions } from '../../composition/programs.mjs'
import { Brief } from '../../composition/plan.mjs'
import { withRoom } from '../subject.mjs'
import { history } from './subject.mjs'

// Neither the child name nor a live handler makes an event public. Use
// a matching note so a leaked private answer would include actual text.
for (const forward of [false,true]) await withRoom(async ({dir,offer,launch,restart}) => {
  const original = await readFile(offer,'utf8')
  const edited = original.replace('as report','as editor').replaceAll('@report','@editor')
  await writeFile(offer,forward ? edited : edited.replace('events reported @editor#reported',''))
  const client = launch('client.mjs')
  await client.connect()
  const path = './exports/mix.wav'
  assert.equal((await client.send('remind with { book: @can } as mix-2')).kind,'started')
  assert.equal((await client.send(`@can:save --text "${path}: private words"`)).id,7)
  assert.equal((await client.send('@mine:save --text different')).id,7)
  for (const [line,column] of [['@can.saved',6],['  @can.saved',8],['@can.toString',6],['@editor.active',9]]) {
    const reply = await client.send(line)
    assert.equal(reply.kind,'error')
    assert.equal(reply.column,column)
    assert.match(reply.message,/public output/)
  }
  assert.match((await client.send('@can#saved')).message,/--history/)
  await client.close()
  for (const bad of ['@can.active','@can:archive --id 7','@mine#toString','@editor#reported','@today#reported']) {
    assert.equal((await history(dir,bad)).kind,'error',bad)
  }
  const ref = '@mix-2#reported'
  const before = await history(dir,ref)
  if (forward) assert.deepEqual(before.events,[])
  else assert.equal(before.kind,'error')
  const scan = launch('client.mjs','--scan',path)
  const response = JSON.parse(await scan.line())
  await scan.close()
  const [event] = emissions(await log(dir,'instances/editor',Brief))
  assert.deepEqual(event.data,{path,change:event.data.change,ids:[7]})
  assert.deepEqual(response.reports,forward ? [event.data] : [])
  const after = await history(dir,ref)
  if (forward) {
    assert.equal(after.events.length,1)
    assert.deepEqual(after.events[0].data,event.data)
    assert.ok(after.events[0].id)
  } else assert.equal(after.kind,'error')
  const saved = await history(dir,'@can#saved')
  assert.deepEqual(saved.events.map(row => row.data),[{id:7,text:`${path}: private words`}])
  await writeFile(offer,original)
  await restart()
  // Both books contain ID 7. Reopening must not default the second name
  // to the first, even when every report has the expected numeric ID.
  const again = launch('client.mjs')
  await again.connect()
  for (const [actor,text] of [['mine','different'],['can',`${path}: private words`]]) {
    const active = await again.send(`@${actor}.active`)
    assert.deepEqual(active,{kind:'output',actor,name:'active',value:[{id:7,text}]})
    const result = await history(dir,`@${actor}#saved`)
    assert.deepEqual(result.events.map(row => row.data),active.value)
    if (actor === 'can') assert.deepEqual(result,saved)
  }
  await again.close()
  assert.deepEqual(await history(dir,ref),after)
  assert.equal((await history(dir,'@editor#reported')).kind,'error')
})
console.log('Public alias and matching IDs follow the saved forwarding declaration, not the internal event or edited file.')
