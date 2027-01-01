import { check as builder } from './builder.mjs'
import { check as blind } from './blind.mjs'
import { variants } from './variants.mjs'
import { run } from './subject.mjs'
import { compareSuites } from '../comparison.mjs'

// Change just one dimension of each inspection. Carry the new API order
// through subsequent snapshots, never across step boundaries.
function inspection(name, valid, edit) {
  return {name,valid,wrap:run => async steps => {
    const rows = await run(steps)
    const calls = []
    for (const [i,row] of rows.entries()) {
      const batch = row.calls.slice(calls.length)
      if (steps[i].op === 'answers' && batch.length > 1) edit(batch,row.reply)
      calls.push(...batch)
      row.calls = calls.slice()
    }
    return rows
  }}
}
const controls = [
  inspection('reverse lookup schedule',true,batch => batch.reverse()),
  inspection('duplicate one lookup instead of another',false,batch => { batch[1] = {...batch[0]} }),
  inspection('reverse displayed history',false,(_,reply) => reply.reverse()),
]

function normalize(rows) {
  const requests = new Map(), notebooks = new Map()
  function label(names,key) {
    if (typeof key !== 'string' || !key) return key
    if (!names.has(key)) names.set(key,String(names.size))
    return names.get(key)
  }
  const calls = []
  return rows.map(row => {
    const {reply,saved} = row
    const batch = row.calls.slice(calls.length).map(call => ({...call,
      request:label(requests,call.request),notebook:label(notebooks,call.notebook)}))
    if (Array.isArray(reply)) batch.sort((a,b) => Number(a.request) - Number(b.request))
    calls.push(...batch)
    return {
      calls:calls.slice(),
      saved:saved.map(event => ({...event,notebook:label(notebooks,event.notebook)})),
      reply:Array.isArray(reply) ? reply.map(row => ({...row,request:label(requests,row.request)})) : reply,
    }
  })
}

await compareSuites({builder,blind,run,variants:[...variants,...controls],normalize,budget:{jobs:2,steps:24}})
