// After independent review. Keep these scores separate from the frozen comparison.
import assert from 'node:assert/strict'
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { check as originalBuilder } from './original-builder.mjs'
import { check as corrected } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { run } from './subject.mjs'

const text = readFileSync('subject.mjs','utf8')
const gate = 'if (isDeepStrictEqual(next, last)) return'
assert.equal(text.split(gate).length,2)
const source = `outputs review @pr.review
outputs summary @pr.review
  -> { commit: .revision, status: .verdict, evidence: .evidence }`
const initial = {revision:'abc123',verdict:'pending',evidence:{log:'running',checks:['lint','build','test','docs']}}
const changes = [
  ['lint','build','types','docs'], // only the third check
  ['lint','build','types','docs'], // repeat with a fresh array
  ['lint','build','types','links'],
  ['lint','format','types','links'],
  ['style','format','types','links'],
  ['lint','build','test','docs'], // back to the initial state
]
async function trailingFields(subject) {
  const steps=changes.map(checks=>({op:'set',value:{...initial,evidence:{log:'running',checks}}}))
  const frames=await subject(structuredClone({source,initial,steps}))
  assert.equal(frames.length,7)
  const delivered=[]
  for (const [i,step] of steps.entries()) {
    if (i!==1) delivered.push(step.value)
    const summary=({revision,verdict,evidence})=>({commit:revision,status:verdict,evidence})
    const frame=structuredClone(frames[i+1])
    assert.deepEqual(frame.current,{review:step.value,summary:summary(step.value)})
    assert.deepEqual(frame.received.review,delivered)
    assert.deepEqual(frame.received.summary,delivered.map(summary),`summary notification after write ${i+1}`)
    assert.equal(frame.writes,i+1)
  }
}

// Test the actual listener before delivery. The full review remains correct.
async function mutation(name, expression, expected) {
  const file=`./test-${name}.mjs`
  const mutant = `const truncate = record => Object.fromEntries(Object.entries(record).map(([k,v]) =>
    [k, typeof v === 'object' ? {log:v.log, length:v.checks.length, checks:${expression}} : v]))
    if (Object.hasOwn(next, 'revision') && Object.hasOwn(next, 'verdict') && Object.hasOwn(next,'evidence')
      ? isDeepStrictEqual(next,last) : isDeepStrictEqual(truncate(next),truncate(last))) return`
  writeFileSync(file,text.replace(gate,mutant),{flag:'wx'})
  try {
    const {run:altered}=await import(file)
    for (const [label,check] of Object.entries({originalBuilder,blind,corrected,trailingFields})) {
      let issue, error
      try { await check(async input=>{try{return await altered(input)}catch(e){issue=e;throw e}}) }
      catch (e) {error=e}
      if (issue) throw issue
      if (error && error.code!=='ERR_ASSERTION') throw error
      const outcome = error ? 'caught' : 'miss'
      console.log(name,label,outcome,error?.message.split('\n')[0]??'')
      assert.equal(outcome,expected[label])
      if(label==='trailingFields') assert.match(error.message,/summary notification after write 1/)
    }
  } finally { unlinkSync(file) }
}
await trailingFields(run)
for (const [key, expr] of [['first','v.checks.slice(0,1)'],['first-two','v.checks.slice(0,2)'],['ends','[v.checks[0],v.checks.at(-1)]']]) {
  await mutation(key,expr,{originalBuilder:'miss',blind:'miss',corrected:'caught',trailingFields:'caught'})
}

// A different object prototype cannot change the declared JSON. Never clone
// the actual submission before applying its independence checks.
function plainJSON(value) {
  if (Array.isArray(value)) return value.map(plainJSON)
  if (value===null || typeof value!=='object') return value
  const record=Object.create(null)
  for (const [key,child] of Object.entries(value)) record[key]=plainJSON(child)
  return record
}
const alternative=async input=>plainJSON(await run(input))
await assert.rejects(originalBuilder(alternative),{code:'ERR_ASSERTION'})
await blind(alternative)
await corrected(alternative)
await trailingFields(alternative)
console.log('Detached null-prototype records: frozen builder false alarm; corrected, blind and trailingFields accepted')
