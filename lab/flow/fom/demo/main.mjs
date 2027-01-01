import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join, parse } from 'node:path'
import { tmpdir } from 'node:os'
import { Effect } from 'effect'
import { formatLocation } from '@kalfa/diagnostics/Diagnostic'
import { room, samples } from './room.mjs'
import { dispatcher, prepare } from './session.mjs'

const [path, caller] = process.argv.slice(2)
const dir = mkdtempSync(join(tmpdir(),'fabsh-'))
try {
  const host = room(dir)
  let checked
  try {
    const name = parse(path).name
    checked = prepare({path, text:readFileSync(path,'utf8')}, name, caller ?? `${name} as today`, host.declarations)
  } catch (error) {
    const report = error.diagnostic?.fields
    const where = report?.location ? formatLocation(report.location) : path
    console.error(`${where}: ${report?.message ?? error.message}`)
    if (report?.hint) console.error(report.hint)
    process.exitCode = 1
  }
  if (checked) await run(checked,host)
} finally { rmSync(dir, {recursive:true, force:true}) }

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
    const states = new Map()
    const dispatch = dispatcher(plan, job, client, {
      progress: {load:key => states.get(key), save:(key, state) => states.set(key,structuredClone(state))},
      publish: (name, data) => console.log(`#${name}`, JSON.stringify(data)),
    })
    yield* Effect.promise(async () => {
      for (const start of plan.starts) {
        for await (const sample of samples(start, job.hosts.get(start.alias))) {
          console.log(`@${sample.source.join('#')}`, JSON.stringify(sample.data))
          await dispatch(sample)
        }
      }
    })
  })))
}
