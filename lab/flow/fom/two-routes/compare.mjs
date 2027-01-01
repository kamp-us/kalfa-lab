import { isDeepStrictEqual as same } from 'node:util'
import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'

// Run each suite against a live packed build. For the trace controls, use a
// fresh detached copy of that run. Changed commands must execute on disk.
const original = {name:'original',valid:true,wrap:f=>f}
for(const [suite, check] of Object.entries({builder,blind})) {
  const cases=[]
  let accepted=false
  for(const variant of [original,...variants]) {
    let runs=0, steps=0, diff, error, rejected
    async function observe(input) {
      try {
        const i=runs++
        steps+=input.steps.length
        if(runs>6||steps>42) throw Error('over budget')
        if(variant===original) {
          const before=structuredClone(input)
          const rows=await run(input)
          cases.push({input:before,rows:structuredClone(rows)})
          return rows
        }
        const baseline=cases[i]
        if(!baseline||!same(baseline.input,input)) throw Error('changed test input')
        const result=await variant.wrap(request=>same(request,baseline.input)
          ? Promise.resolve(structuredClone(baseline.rows)) : run(request))(input)
        if(!diff&&!same(baseline.rows,result)) {
          const at=result.findIndex((row,j)=>!same(row,baseline.rows[j]))
          const prior=baseline.rows[at]
          diff={run:i+1,step:at+1,fields:Object.keys(prior).filter(k=>!same(prior[k],result[at][k]))}
        }
        if(!diff&&JSON.stringify(baseline.rows)!==JSON.stringify(result)) diff='order'
        return result
      } catch(e){error=e;throw e}
    }
    try {await check(observe)} catch(e) {
      if(e.code==='ERR_ASSERTION') rejected=e.message.slice(0,400)
      else error=e
    }
    if(variant===original) accepted=!error&&!rejected&&runs>0
    const outcome=!accepted||!runs||error||variant!==original&&!diff?'inconclusive'
      :variant.valid?rejected?'false alarm':'accepted':rejected?'caught':'miss'
    console.log(JSON.stringify({suite,variant:variant.name,runs,steps,outcome,diff,rejected,error:error?.stack}))
    if(outcome!==(variant.valid?'accepted':'caught')) process.exitCode=1
    if(!accepted) break
  }
}
