import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Effect } from 'effect'
import { readScript } from '../script.ts'
import { link } from '../engine.ts'
import { createRepository } from './git.mjs'
import { GitHub, pullRequest } from './pull-request.mjs'
import { native } from './checks.mjs'

export async function run(steps, text=readFileSync(new URL('./ci.fab',import.meta.url),'utf8'), checks=native, observe) {
  const plan = link(readScript({path:'ci.fab',text}),checks.declarations)
  return execute(steps,plan,checks,observe)
}

// Hold the answer, not the test. Both implementations use the same caller,
// push schedule and PR. Only the caller's report operation changes the PR.
function connect(checks, services, pr, pending) {
  return ({alias,program,args}) => {
    if (program === GitHub) return Effect.succeed({alias,notebook:alias,
      async invoke(method,request) {
        if (method !== 'send' || request.target[1] !== 'report') throw Error('Unexpected PR call')
        return {kind:'success',value:pr.report(request.input)}
      },
    })
    if (program !== checks.declarations.checks) throw Error('Unexpected CI Program')
    return checks.open(services,alias,args).pipe(Effect.map(check => ({alias,notebook:alias,
      async invoke(method,request) {
        if (method !== 'send' || !Object.hasOwn(program.operations, request.target[1])) throw Error('Unexpected test call')
        const {commit} = request.input
        const flight = pending.get(commit)
        if (!flight || flight.started) throw Error(`Unexpected test request ${commit}`)
        flight.started = true
        const answer = await check(request)
        flight.ready.resolve()
        await flight.release.promise
        return answer
      },
    })))
  }
}

// A session ends only after all its answers have arrived. Release its native
// Programs before opening another session on the same directory.
function session(plan, checks, repo, services, steps, snapshot) {
  const pr = pullRequest(services.dir)
  const pending = new Map(), progress = new Map()
  const io = {
    load:key => progress.get(key), save:(key,value) => progress.set(key,structuredClone(value)),
    mapped() {}, readOutput() { throw Error('No CI output bindings') },
  }
  async function play(job) {
    for (const step of steps) {
      switch (step.op) {
        case 'push': {
          const event = services.git.push(step)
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
        case 'read': case 'reopen': break
        default: throw Error('Unknown action')
      }
      snapshot(pr.view())
    }
    if (pending.size) throw Error('Finish outstanding calls before reopening')
  }
  const launch = plan.launch(connect(checks,services,pr,pending))
  return Effect.runPromise(Effect.scoped(Effect.flatMap(launch, job => Effect.promise(() => play(job)))))
}

export async function execute(steps, plan, checks, observe = () => {}) {
  const repos = plan.starts.filter(start => start.program === GitHub)
  if (repos.length !== 1) throw Error('Expected one local GitHub stand-in')
  const dir = mkdtempSync(join(tmpdir(),'fabsh-ci-'))
  try {
    const runs = [], observations = []
    const services = {dir,git:createRepository(dir),observe,ran:row => runs.push(row)}
    const snapshot = view => observations.push(structuredClone({...view,runs}))
    let group = []
    for (const step of steps) {
      if (step.op === 'reopen') {
        await session(plan,checks,repos[0],services,group,snapshot)
        group = []
      }
      group.push(step)
    }
    await session(plan,checks,repos[0],services,group,snapshot)
    return observations
  } finally { rmSync(dir,{recursive:true,force:true}) }
}
