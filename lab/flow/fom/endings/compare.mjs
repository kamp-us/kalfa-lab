import { isDeepStrictEqual as equal } from 'node:util'
import { run } from './subject.mjs'
import { sharedSnapshot } from './evidence.mjs'
import { variants } from './variants.mjs'
import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'

const original = {name:'original',valid:true,wrap:f=>f}
async function compare([suite,check]) {
  const baseline = []
  let accepted = false
  for(const variant of [original,...variants]) {
    let runs=0, steps=0, issue, diff, rejected
    const subject=async request=>{
      try {
        const n=runs++
        steps+=request.steps.length
        if(runs>6 || steps>36) throw Error('over budget')
        const input=structuredClone(request)
        const result=await variant.wrap(run)(request)
        if(variant===original) baseline.push({input,result:structuredClone(result)})
        else {
          if(!equal(input,baseline[n]?.input)) throw Error('case differs from baseline')
          const raw=baseline[n].result
          if(!diff&&!equal(raw,result)) {
            const i=result.findIndex((row,i)=>!equal(row,raw[i]))
            diff={run:runs,step:i+1,field:Object.keys(raw[i]).find(key=>!equal(raw[i][key],result[i][key]))}
          }
          if (!diff && sharedSnapshot(raw)!==sharedSnapshot(result)) diff='shared snapshot'
          if(!diff && JSON.stringify(raw)!==JSON.stringify(result)) diff='order'
        }
        return result
      }catch(error){issue=error;throw error}
    }
    try{await check(subject)}catch(error){if(error.code==='ERR_ASSERTION') rejected=error.message.slice(0,300);else issue=error}
    if(variant===original) accepted=!issue&&!rejected&&runs>0
    const outcome=issue||!accepted||!runs||variant!==original&&!diff?'inconclusive':variant.valid?rejected?'false alarm':'accepted':rejected?'caught':'miss'
    console.log(JSON.stringify({suite,variant:variant.name,outcome,runs,steps,diff,issue:issue?.stack,rejected}))
    if(outcome!==(variant.valid?'accepted':'caught')) process.exitCode=1
  }
}
await Promise.all(Object.entries({builder,blind}).map(compare))
