import { Program } from '@kalfa/program'
import { Effect, Schema as S } from 'effect'
import { linkOperation } from '../operation.ts'

// Unlike the fixed CI checkout, this connector returns a different commit.
// Both resolutions are in flight on one instance. Release the newer one first.
const input = S.Struct({commit:S.String, repo:S.String})
const receipt = S.Struct({requested:S.String, actual:S.String, owner:S.String})
const programs = {
  git: Program.make('Git', {args:{}, events:{}, outputs:{}, operations:{
    checkout: {input, success:input, error:S.Never},
  }}),
  audit: Program.make('Audit', {args:{}, events:{}, outputs:{}, operations:{
    record: {input:receipt, success:receipt, error:S.Never},
  }}),
}
const original = `from . use git, audit

git as tree
audit as log

operations resolve --commit --repo (
  -> @tree:checkout
  -> { requested: $commit, actual: .commit, owner: $repo }
  -> @log:record
)`
const typo = original.replace('$commit','$typo')
const sources = {
  original, typo,
  moved: typo.replace('  -> {','\n     -> {'),
  reverse: original.replace('--commit --repo','--repo --commit'),
  swap: original.replace('$commit, actual: .commit','.commit, actual: $commit'),
  duplicate: original.replace('--repo','--commit'),
  old: original.replace('--commit --repo','{ commit, repo }'),
}

export async function observe([{mode, inputs}]) {
  const row = {opened:[],checkouts:[],records:[],replies:[],error:null}
  const flights = inputs.map(() => ({started:Promise.withResolvers(), release:Promise.withResolvers()}))
  function connect({alias}) {
    row.opened.push(alias)
    return Effect.succeed({alias, notebook:alias,
      async invoke(method, {target, input}) {
        if (method !== 'send') throw Error(`Unexpected ${method}`)
        if (alias === 'tree' && target[1] === 'checkout') {
          const gate = flights[row.checkouts.length]
          row.checkouts.push(structuredClone(input))
          gate.started.resolve()
          await gate.release.promise
          return {kind:'success', value:{commit:`resolved/${input.commit}`, repo:`mirror/${input.repo}`}}
        }
        if (alias !== 'log' || target[1] !== 'record') throw Error(`Unexpected call ${target}`)
        row.records.push(structuredClone(input))
        return {kind:'success', value:input}
      },
    })
  }
  let plan
  try { plan = linkOperation({path:'resolve.fab', text:sources[mode]}, programs) }
  catch (error) {
    if (!error.diagnostic) throw error
    const {path,line,column} = error.diagnostic.fields.location
    row.error = {path,line,column,code:error.diagnostic.declared.code}
    return [row]
  }
  const job = await Effect.runPromise(plan.launch(connect))
  const replies = []
  for (const [index,input] of inputs.entries()) {
    const reply = job.invoke('send',{
      target:['ci','resolve'], notebook:'ci', id:`request-${index}`, input,
    })
    replies.push(reply)
    // A connector may yield before entering checkout. Don't use timing as evidence.
    await Promise.race([flights[index].started.promise, reply])
  }
  for (const index of [1,0]) {
    flights[index].release.resolve()
    const answer = await replies[index]
    if (answer.kind !== 'success') throw Error(`Unexpected ${answer.kind}`)
    row.replies[index] = answer.value
  }
  return [row]
}
