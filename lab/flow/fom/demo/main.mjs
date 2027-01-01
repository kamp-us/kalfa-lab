import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { dirname, join, parse, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { Effect } from 'effect'
import { formatLocation } from '@kalfa/diagnostics/Diagnostic'
import { room, samples } from './room.mjs'
import { dispatcher, prepare } from './session.mjs'
import { ciRoom } from '../ci/play.mjs'

// The Lab mounts fixed rooms, not executable configuration from user files.
// Import sources belong to directories. No guesses from the file name, the
// caller's working directory, or which operation a script tries to call.
function mount(path, dir, legacyCI) {
  const root = realpathSync(process.env.FABSH_LAB_ROOT ?? join(import.meta.dirname,'../../../..'))
  const folder = relative(root, realpathSync(dirname(path)))
  const demos = room(dir)
  const local = names => ({
    declarations:Object.fromEntries(names.map(name => [name,demos.declarations[name]])),
    play:checked => run(checked,demos),
  })
  switch (folder) {
    case 'examples/ci': return ciRoom(legacyCI ? undefined : dirname(path))
    case 'lab/flow/fom/ci': return ciRoom()
    case 'examples/overnight': return local(['feedback','repair','checks'])
    case 'examples/remind': return {
      ...local(['watch','brief','audit']),
      sampleStart:'example with { book: @mine } as today',
    }
    default: return legacyCI ? ciRoom() : local(Object.keys(demos.declarations))
  }
}

const args = process.argv.slice(2)
const legacyCI = args[0] === '--ci'
if (legacyCI) args.shift()
const [path, caller] = args
const dir = mkdtempSync(join(tmpdir(),'fabsh-'))
try {
  const host = mount(path,dir,legacyCI)
  // A filename isn't necessarily a language identifier (from.fab, ci.v1.fab).
  // Only an explicit caller needs to name the file it is starting.
  const name = caller === undefined ? 'example' : parse(path).name
  const start = caller ?? host.sampleStart ?? 'example as today'
  const checked = prepare({path, text:readFileSync(path,'utf8')},name,start,host.declarations)
  await host.play(checked)
} catch (error) {
  const report = error.diagnostic?.fields
  const where = report?.location ? formatLocation(report.location) : error.sourcePath ?? path
  console.error(`${where}: ${report?.message ?? error.message}`)
  if (report?.hint) console.error(report.hint)
  process.exitCode = 1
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
