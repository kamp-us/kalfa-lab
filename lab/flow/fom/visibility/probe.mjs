import assert from 'node:assert/strict'
import {readFileSync, writeFileSync, unlinkSync} from 'node:fs'
import {check as builder} from './builder.mjs'
import {check as blind} from './blind.mjs'
import {run} from './subject.mjs'

// Exercise matching text and unrelated text independently, keeping the export identity
// identical across fresh runs. Inspect the reopened listener, not the terminal output.
const path = 'night-drive.wav'
const first = {id:7,text:`${path}: Kick at bar 33`}
const third = {id:9,text:`${path}: Vocal at 2:10`}
const baseline = {id:8,text:'sunrise.wav: Bring the strings back.'}
const restart = {op:'restart'}, inspect = {op:'inspect'}
function scan(notes, change='export-1') { return {op:'export', path, change, notes} }
for(const forward of [false,true]) {
  async function observe(matching,second) {
    const notes = [matching,second,third]
    const steps = [scan(notes),restart,inspect,inspect,scan([second,third],'export-2'),restart,inspect,inspect]
    const trace = await run({forward,steps})
    for(const [i,snapshot] of trace.entries()) {
      const count = i<4?1:2
      const inputs = [steps[0],steps[4]].slice(0,count).map(({op,...data})=>data)
      const replies = inputs.map((row,i)=>({...row,notes:i?[third]:[matching,third]}))
      const emitted = replies.map(({path,change,notes})=>({name:'reported',data:{path,change,ids:notes.map(n=>n.id)}}))
      const history = forward ? emitted : []
      assert.deepEqual(snapshot,{inputs,replies,emitted,history,received:history,reads:count,sends:count})
    }
    const {inputs,...visible} = trace[3]
    console.log(JSON.stringify({forward,inputs,...visible,afterRemovingRowFromInput:trace[7].received}))
    return visible
  }
  const original = await observe(first,baseline)
  assert.deepEqual(await observe(first,{...baseline,text:'sunrise.wav: Only the outro.'}),original)
  const changed = await observe({...first,text:`${path}: Snare at bar 33`},baseline)
  assert.notDeepEqual(changed.replies,original.replies)
  assert.deepEqual(changed.emitted,original.emitted)
  assert.deepEqual(changed.history,original.history)
  assert.deepEqual(changed.received,original.received)
}

// Apply one source mutation per build, before the listener sees any data.
const source=readFileSync('subject.mjs','utf8')
for (const [name,before,after,field] of [
  ['leak', 'listener.operations.receive(event)', 'listener.operations.receive({...event,notes:state.replies.at(-1).notes})', 'received'],
  ['leak-after-reopen', 'listener.operations.receive(event)', 'listener.operations.receive(steps[0]?.op === "restart" ? {...event,extra:{text:state.inputs.at(-1).notes[0]?.text ?? ""}} : event)', 'received'],
  ['copy','listener.operations.receive(event)','listener.operations.receive(structuredClone(event))',null],
]) {
  assert.equal(source.split(before).length,2)
  const file=`./test-${name}.mjs`
  writeFileSync(file,source.replace(before,after),{flag:'wx'})
  try {
    const modified=await import(file)
    const sample=await modified.run({forward:true,steps:[scan([first,baseline,third]),restart,scan([baseline,third],'export-2'),inspect]})
    console.log(name, JSON.stringify(sample.at(-1).received))
    for(const [suite,check] of Object.entries({builder,blind})) {
      let error, crash
      try {await check(async request=>{try{return await modified.run(request)}catch(e){crash=e;throw e}})}catch(e){error=e}
      if(crash) throw crash
      console.log(name,suite,error?.message.split('\n')[0]??'accepted')
      if(field) { assert.equal(error?.code,'ERR_ASSERTION'); assert.match(error.message.split('\n')[0],new RegExp(field)) }
      else if(error) throw error
    }
  }finally {unlinkSync(file)}
}
