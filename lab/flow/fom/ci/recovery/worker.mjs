import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { checkpoints } from '../../../host.ts'
import { link } from '../../engine.ts'
import { readScript } from '../../script.ts'
import { scripted } from '../checks.mjs'
import { createRepository } from '../git.mjs'
import { GitHub, pullRequest } from '../pull-request.mjs'

const [, , dir, , key] = process.argv
const file = path => ({path, text:readFileSync(join(process.env.FABSH_LAB_ROOT, path),'utf8')})
const checks = scripted(file('examples/ci/programs/checks.fab'))
const plan = link(readScript(file('examples/ci/ci.fab')), checks.declarations)
const pr = pullRequest(dir)
const progress = join(dir,'progress')
mkdirSync(progress,{recursive:true})
function record(kind, data) {
  appendFileSync(join(dir,'witness.ndjson'),JSON.stringify({kind,data})+'\n')
}

// A restart has the pushed event and the journals but not the original
// in-memory checkout. The completed test already removed its working copy.
const git = createRepository(dir)
if (!pr.view().pushes.length) {
  pr.push(git.push({key,author:key === 'A' ? 'human' : 'agent',verdict:key === 'A' ? 'passed' : 'failed'}))
}
const [data] = pr.view().pushes
const services = {dir, git, observe:call => record('handler',call.operation), ran:run => record('run',run)}
const job = plan.launch(({alias, program}) => {
  if (program === GitHub) return Effect.succeed({alias,notebook:alias,
    async invoke(method, request) {
      if (method !== 'send' || request.target[1] !== 'report') throw Error('Unexpected report')
      record('report',request.input)
      return {kind:'success',value:pr.report(request.input)}
    },
  })
  return checks.open(services,alias).pipe(Effect.map(call => ({alias,notebook:alias,
    async invoke(method, request) {
      const {id, notebook, input} = request
      record('outer',{method,id,notebook,input})
      const answer = await call(request, method)
      if (answer.kind === 'success') record('answer',answer.value)
      return answer
    },
  })))
})
const result = await Effect.runPromise(Effect.scoped(Effect.flatMap(job, client => Effect.promise(() =>
  client.handle({source:['repo','pushed'],id:data.sha,data},{...checkpoints(progress),mapped(){}})))))
console.log(result)
