import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Effect } from 'effect'
import { readScript } from '../script.ts'
import { link } from '../engine.ts'
import { createRepository } from './git.mjs'
import { GitHub, Checks, pullRequest } from './pull-request.mjs'

export const declarations = {github:GitHub, checks:Checks}

export async function run(steps, text=readFileSync(new URL('./ci.fab',import.meta.url),'utf8')) {
  return execute(steps,link(readScript({path:'ci.fab',text}),declarations))
}

// The test host controls when Checks returns. It never supplies a verdict or
// calls report on behalf of the script. The child process determines the exit.
export async function execute(steps, plan) {
  const repos = plan.starts.filter(start => start.program === GitHub)
  if (repos.length !== 1) throw Error('Expected one local GitHub stand-in')
  const [repo] = repos
  const dir = mkdtempSync(join(tmpdir(),'fabsh-ci-'))
  try {
    const git = createRepository(dir)
    const pending = new Map(), progress = new Map(), runs = [], observations = []
    const io = {
      load:key => progress.get(key), save:(key,value) => progress.set(key,structuredClone(value)),
      mapped() {}, readOutput() { throw Error('No CI output bindings') },
    }
    let pr = pullRequest(dir)
    async function invoke(method,request) {
      if (method !== 'send') throw Error('No uncertain deliveries in this local run')
      const [alias,op] = request.target
      const program = plan.starts.find(start => start.alias === alias)?.program
      if (program === GitHub && op === 'report') return {kind:'success',value:pr.report(request.input)}
      if (program !== Checks || op !== 'run') throw Error('Unexpected call')
      const {commit} = request.input
      const flight = pending.get(commit)
      if (!flight || flight.started) throw Error(`Unexpected test request ${commit}`)
      flight.started = true
      const {tested,exit,evidence} = await git.check(commit)
      runs.push({commit,tested,exit})
      flight.ready.resolve()
      await flight.release.promise
      return {kind:'success',value:{commit,verdict:exit===0?'passed':'failed',evidence}}
    }
    const launch = () => Effect.runPromise(plan.launch(({alias}) =>
      Effect.succeed({alias,notebook:alias,invoke})))
    let job = await launch()
    for (const step of steps) {
      switch (step.op) {
        case 'push': {
          const event = git.push(step)
          pr.push(event)
          const flight = {key:step.key,ready:Promise.withResolvers(),release:Promise.withResolvers()}
          pending.set(event.sha,flight)
          flight.done = job.handle({id:event.sha,source:[repo.alias,'pushed'],data:event},io)
          await Promise.race([flight.ready.promise,flight.done.then(() => { throw Error('Push did not start a check') })])
          break
        }
        case 'finish': {
          const entry = [...pending].find(([,flight]) => flight.key === step.key)
          if (!entry) throw Error('No such pending check')
          const [sha,flight] = entry
          flight.release.resolve()
          if (await flight.done !== 'done') throw Error('Incomplete handler')
          pending.delete(sha)
          break
        }
        case 'read': break
        case 'reopen':
          if (pending.size) throw Error('Finish outstanding calls before reopening')
          pr = pullRequest(dir)
          progress.clear()
          job = await launch()
          break
        default: throw Error('Unknown action')
      }
      observations.push(structuredClone({...pr.view(),runs}))
    }
    if (pending.size) throw Error('Outstanding checks')
    return observations
  } finally { rmSync(dir,{recursive:true,force:true}) }
}
