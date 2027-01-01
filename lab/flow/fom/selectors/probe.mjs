import assert from 'node:assert/strict'
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { run } from './subject.mjs'

const initial = {revision:'abc123',verdict:'pending',evidence:{log:'running',checks:['lint','build']}}
const evidence = {...initial, evidence:{log:'running',checks:['lint','tests']}}
const verdict = {...evidence, verdict:'verified'}
const revision = {...verdict, revision:'def456'}
const steps = [evidence,verdict,structuredClone(verdict),null,revision,initial].map(value =>
  value ? {op:'set',value} : {op:'read'})
function experiment(include) {
  return structuredClone({initial,steps,source:`outputs review @pr.review
outputs summary @pr.review
  -> { commit: .revision, status: .verdict${include ? ', evidence: .evidence' : ''} }`})
}
for (const include of [false,true]) {
  const request=experiment(include)
  const frames=await run(request)
  const full=[0,1,2,2,2,3,4]
  const summary=include ? full : [0,0,1,1,1,2,3]
  const count=key=>frames.map(frame=>frame.received[key].length)
  assert.deepEqual(count('review'),full)
  assert.deepEqual(count('summary'),summary)
  assert.deepEqual(frames.map(frame=>frame.writes),[0,1,2,3,3,4,5])
  assert.deepEqual(frames[1].received.review,[evidence])
  assert.deepEqual(frames[1].received.summary,include?[{commit:'abc123',status:'pending',evidence:evidence.evidence}]:[])
  console.log(request.source,JSON.stringify({full,summary,afterEvidence:frames[1].received}))
  const copy=structuredClone(frames)
  frames[1].received.review[0].evidence.checks.pop()
  frames[1].current.review.evidence.checks.pop()
  request.initial.evidence.checks.push('other')
  assert.deepEqual(frames.slice(2),copy.slice(2))
  assert.deepEqual(frames[0],copy[0])
}

// Mutate the callback gate before delivery, not the observations.
const code=readFileSync('subject.mjs','utf8')
const gate='if (isDeepStrictEqual(next, last)) return'
assert.equal(code.split(gate).length,2)
const dispatch = 'for (const notify of listeners) notify(changed)'
assert.equal(code.split(dispatch).length,2)
for (const [name,replacement,valid,target=gate] of [
  ['identity','if (next === last) return',false],
  ['skip-nested',`if (Object.entries(next).every(([key,v]) => typeof v === 'object' || v === last[key])) return`,false],
  ['copy','if (isDeepStrictEqual(structuredClone(next), last)) return',true],
  ['reverse-order','for (const notify of listeners.toReversed()) notify(changed)',true,dispatch],
  ['summary-only',`listeners[0](changed)
        if (changed.verdict !== history.at(-1).current[selectors[0][0]].verdict ||
            changed.revision !== history.at(-1).current[selectors[0][0]].revision) listeners[1](changed)`,false,dispatch],
]) {
  const file=`./test-${name}.mjs`
  writeFileSync(file,code.replace(target,replacement),{flag:'wx'})
  try {
    const modified=await import(file)
    const trace=await modified.run(experiment(true))
    console.log(name,'summary callback counts',trace.map(f=>f.received.summary.length).join(','))
    for(const [suite,check] of Object.entries({builder,blind})) {
      let failure, rejection
      try {await check(async input=>{try{return await modified.run(input)}catch(e){failure=e;throw e}})}catch(e){rejection=e}
      if(failure) throw failure
      console.log(name,suite,rejection?.message.slice(0,180)??'accepted')
      if(valid) { if(rejection) throw rejection }
      else assert.equal(rejection?.code,'ERR_ASSERTION')
    }
  } finally {unlinkSync(file)}
}
