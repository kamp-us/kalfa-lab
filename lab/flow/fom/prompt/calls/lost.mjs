import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Notes } from '../../../../../examples/notes/whole/Notes.ts'
import { log } from '../../composition/programs.mjs'
import { withRoom } from '../subject.mjs'

await withRoom(async ({dir, launch, restart, limit}) => {
  const read = name => readFileSync(join(dir,name),'utf8')
  const journal = () => limit(log(dir,'mine',Notes),'Notes journal')
  const sends = [], answers = []
  let offset = 0
  function traffic() {
    const calls = read('calls.log').trim().split('\n').map(line => JSON.parse(line))
    const batch = calls.slice(offset)
    offset = calls.length
    return batch
  }

  async function disconnect(text) {
    const hold = join(dir,'hold')
    writeFileSync(hold,'')
    const child = spawn(process.execPath,[join(import.meta.dirname,'../client.mjs'),dir])
    const closed = once(child,'close')
    let output = ''
    child.stdout.on('data',chunk => { output += chunk })
    child.stdin.end(text+'\n')
    try {
      const deadline = Date.now()+15000
      while (!existsSync(join(dir,'committed'))) {
        assert.equal(child.exitCode,null,`early client exit: ${output}`)
        assert.ok(Date.now()<deadline,'no archive commit')
        await delay(10)
      }
      const rows = await journal(), request = read('committed')
      const ok = rows.find(row => row.msg?._tag === 'step_ok' && row.msg.cmd.id === request)
      assert.equal(ok?.msg.cmd.operation,'archive')
      assert.deepEqual(ok.msg.cmd.input,{id:7})
      assert.ok(rows.some(row => row._tag === 'applied' && row.sourceId === ok.id))
      assert.ok(child.kill('SIGKILL'))
      assert.deepEqual(await limit(closed,'lost caller'),[null,'SIGKILL'])
      assert.equal(output,'')
    } finally {
      if (!child.killed) child.kill('SIGKILL')
      unlinkSync(hold)
    }
  }

  async function submit(operation,input,reply,mode) {
    const [[flag,value]] = Object.entries(input)
    const text = `@mine:${operation} --${flag} ${value}`
    if (mode === 'lose') await disconnect(text)
    else {
      if (mode === 'reject') writeFileSync(join(dir,'reject-input'),'')
      const client = launch('client.mjs')
      await client.connect()
      assert.deepEqual(await client.send(text),reply)
      await client.close()
    }
    const batch = traffic()
    assert.equal(batch.length,1)
    const {request} = batch[0], actor = 'mine', notebook = (await journal())[0].state.notebook
    assert.ok(typeof request === 'string' && request && !sends.some(send => send.request === request))
    assert.deepEqual(batch[0],{method:'send',actor,notebook,operation,request,input})
    if (mode === 'lose') assert.equal(read('committed'),request)
    if (mode === 'reject') {
      assert.equal(read('rejected'),request)
      reply = {kind:'unknown',reason:'OutcomeUnknown'}
    }
    sends.push(batch[0])
    answers.push({actor,operation,request,input,reply})
  }

  async function inspect() {
    const before = await journal()
    const client = launch('client.mjs','--answers','--all')
    assert.deepEqual(JSON.parse(await client.line()),answers)
    await client.close()
    const batch = traffic()
    assert.equal(batch.length,sends.length)
    assert.deepEqual(new Set(batch),new Set(sends.map(send => ({...send,method:'lookup'}))))
    assert.deepEqual(await journal(),before)
  }

  const note = {id:7,text:'blue'}, book = 'mine'
  const search = notes => submit('search',{text:note.text},{kind:'found',book,notes})
  await submit('save',{text:note.text},{kind:'saved',book,...note})
  await search([note])
  await submit('archive',{id:7},{kind:'success',value:{edit:41}},'lose')
  await restart()
  await inspect()
  await search([])
  await submit('archive',{id:7},{kind:'failure',error:{_tag:'NotActive',id:7}})
  await inspect()
  await submit('undoArchive',{edit:41},{kind:'success',value:note})
  const restored = await journal()
  await submit('archive',{id:7},{kind:'unknown',reason:'NotAccepted'},'reject')
  assert.deepEqual(await journal(),restored)
  await inspect()
  await restart()
  await inspect()
  await inspect()
  await search([note])
  console.log('lost Archive recovered edit 41; historical searches, NotActive and missing receipt survived restart without resends')
},new URL('./lose.mjs',import.meta.url).href)
