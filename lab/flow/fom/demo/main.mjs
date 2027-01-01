import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, parse } from 'node:path'
import { tmpdir } from 'node:os'
import { Effect } from 'effect'
import { formatLocation } from '@kalfa/diagnostics/Diagnostic'
import { readScript } from '../script.ts'
import { bindings, link } from '../engine.ts'
import { room, samples, supplied } from './room.mjs'

const [path, caller] = process.argv.slice(2)
const dir = mkdtempSync(join(tmpdir(),'fabsh-'))
try {
  const host = room(dir)
  let checked
  try {
    checked = prepare(path,caller,host.declarations)
  } catch (error) {
    const report = error.diagnostic?.fields
    const where = report?.location ? formatLocation(report.location) : path
    console.error(`${where}: ${report?.message ?? error.message}`)
    if (report?.hint) console.error(report.hint)
    process.exitCode = 1
  }
  if (checked) await run(checked,host)
} finally { rmSync(dir, {recursive:true, force:true}) }

function prepare(path, caller, declarations) {
  const name = parse(path).name
  const script = readScript({path, text:readFileSync(path,'utf8')})
  const choices = bindings(caller ?? `${name} as today`, name, script.requirements, supplied)
  const external = Object.fromEntries(Array.from(choices, ([key, target]) => [key,supplied[target]]))
  const plan = link(script, declarations, external)
  const streams = [...plan.definitions.map(d => d.when[0]), plan.forward?.binding]
  for (const alias of streams) {
    if (choices.has(alias)) throw Error(`No event stream on supplied @${alias}`)
  }
  return {choices, plan}
}

async function run({plan, choices}, {attach, connect}) {
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const client = yield* attach(choices)
    const job = yield* plan.launch(start => connect(start).pipe(Effect.map(host => ({
      ...host, async invoke(method, request) {
        const [alias,op] = request.target
        const result = await host.invoke(method, request)
        console.log(`  @${alias}:${op}`, JSON.stringify(request.input))
        return result
      },
    }))))
    for (const [key, value] of choices) console.log(`@${key} = @${value}`)
    yield* Effect.promise(() => play(plan, job, client))
  })))
}

async function play({starts, forward}, {hosts, handle}, client) {
  const progress = new Map(), seen = new Set()
  const io = {
    load: key => progress.get(key), save: (key, state) => progress.set(key, structuredClone(state)),
    mapped() {}, readOutput: (alias, key) => Effect.runPromise((client(alias) ?? hosts.get(alias)).outputs[key]),
  }
  for (const start of starts) {
    for await (const sample of samples(start, hosts.get(start.alias))) {
      const queue = [sample]
      // A call can produce another event. Internal listeners do not depend
      // on whether the file forwards the event to an outside listener.
      for (const event of queue) {
        if (seen.has(event.id)) continue
        if (seen.size >= 100) throw Error('Demo stopped at 100 events. Check for a feedback loop.')
        seen.add(event.id)
        const [binding, name] = event.source
        if (event === sample) console.log(`@${binding}#${name}`, JSON.stringify(event.data))
        if (forward?.binding === binding && forward.event === name) console.log(`#${name}`, JSON.stringify(event.data))
        const status = await handle(event, io)
        if (status !== 'done') throw Error(`Unfinished event @${binding}#${name} in this temporary room`)
        for (const host of hosts.values()) {
          const {events} = await Effect.runPromise(host.log)
          for (const row of events) if (!seen.has(row.id)) queue.push(row)
        }
      }
    }
  }
}
