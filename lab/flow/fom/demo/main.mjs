import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { dirname, join, parse, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { Effect } from 'effect'
import { formatLocation } from '@kalfa/diagnostics/Diagnostic'
import { questionsRoom, room, samples, services } from './room.mjs'
import { repairRoom } from '../repair/room.mjs'
import { dispatcher, prepare } from './session.mjs'
import { ciRoom } from '../ci/play.mjs'
import { configured } from '../startup/programs.mjs'
import { guardScript } from '../../host.ts'

// The Lab mounts fixed rooms, not executable configuration from user files.
// Import sources belong to directories. No guesses from the file name, the
// caller's working directory, or which operation a script tries to call.
export function mount(root, path, dir, legacyCI = false) {
  const folder = relative(root, realpathSync(dirname(path)))
  const demos = room(dir)
  const local = names => ({
    declarations:Object.fromEntries(names.map(name => [name,demos.declarations[name]])),
    room:() => demos,
  })
  switch (folder) {
    case 'examples/questions': {
      const questions = questionsRoom(dir)
      return {declarations:questions.declarations, room:() => questions}
    }
    case 'examples/ci': return ciRoom(legacyCI ? undefined : root)
    case 'lab/flow/fom/ci': return ciRoom()
    case 'examples/overnight':
    case 'examples/overnight/configured': {
      const path = `${folder}/programs/repair.fab`
      const entries = folder === 'examples/overnight' ? undefined : configured(services)
      // Don't load Repair just because a Feedback-only script lives beside it.
      let loaded
      const overnight = () => loaded ??= repairRoom(dir,services,{path,text:readFileSync(join(root,path),'utf8')},entries)
      const direct = entries ? repairRoom(dir,services,undefined,entries) : demos
      const {feedback,checks} = direct.declarations
      return {
        children:entries && Object.fromEntries(['overnight','once'].map(name => [name,() => {
          const path = `${folder}/${name}.fab`
          const absolute = join(root,path)
          return {file:{path,text:readFileSync(absolute,'utf8')},mounted:mount(root,absolute,dir)}
        }])),
        declarations:{feedback,checks,get repair() { return overnight().declarations.repair }},
        room:() => ({...(loaded ?? direct),attach:demos.attach}),
      }
    }
    case 'examples/remind': return {
      ...local(['watch','brief','audit']),
      sampleStart:'example with { book: @mine } as today',
    }
    default: return legacyCI ? ciRoom() : local(Object.keys(demos.declarations))
  }
}

function loadFile(dir, path, caller, legacyCI) {
  const root = realpathSync(process.env.FABSH_LAB_ROOT ?? join(import.meta.dirname,'../../../..'))
  const host = mount(root,path,dir,legacyCI)
  // A filename isn't necessarily a language identifier (from.fab, ci.v1.fab).
  // Only an explicit caller needs to name the file it is starting.
  const name = caller === undefined ? 'example' : parse(path).name
  const start = caller ?? host.sampleStart ?? 'example as today'
  const file = {path,text:readFileSync(path,'utf8')}
  // The shell passes an absolute path. A typed diagnostic for a project
  // file needs the path from the project root, not the local checkout.
  const local = relative(root,realpathSync(path))
  const source = local.startsWith('../') ? file : {...file,path:local}
  const checked = prepare(source,name,start,host.declarations)
  if (checked.plan.questions.length) throw Error('Questions need a persistent room. Use ./fabsh --serve DIR FILE.')
  return {file,host,checked}
}

// The CLI and real process restarts open the same checked file. CI has its
// own external push schedule; it doesn't use this local event loop.
export function openFile(dir, path, caller, observe) {
  return openChecked(dir,loadFile(dir,path,caller,false),observe)
}

function openChecked(dir, {file,host,checked:{plan,choices}}, observe) {
  const room = host.room()
  const connect = room.prepare?.(plan.starts) ?? room.connect
  const {attach} = room
  return Effect.gen(function* () {
    guardScript(dir,JSON.stringify([file.path,file.text]),plan.startup)
    const client = yield* attach(choices)
    const job = yield* plan.launch(start => connect(start).pipe(Effect.map(recipient => ({
      ...recipient, async invoke(method,request) {
        const result = await recipient.invoke(method,request)
        observe?.(request)
        return result
      },
    }))))
    return {plan,choices,client,job}
  })
}

export async function playFile(dir, path, caller, legacyCI = false) {
  const loaded = loadFile(dir,path,caller,legacyCI)
  if (loaded.host.play) return loaded.host.play(loaded.checked)
  const opened = openChecked(dir,loaded,request => {
    const [alias,op] = request.target
    console.log(`  @${alias}:${op}`, JSON.stringify(request.input))
  })
  await run(opened)
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const legacyCI = args[0] === '--ci'
  if (legacyCI) args.shift()
  const [path, caller] = args
  const dir = mkdtempSync(join(tmpdir(),'fabsh-'))
  try { await playFile(dir, path, caller, legacyCI) }
  catch (error) {
    const report = error.diagnostic?.fields
    const where = report?.location ? formatLocation(report.location) : error.sourcePath ?? path
    console.error(`${where}: ${report?.message ?? error.message}`)
    if (report?.hint) console.error(report.hint)
    process.exitCode = 1
  } finally { rmSync(dir, {recursive:true, force:true}) }
}

async function run(opened) {
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const {plan,choices,client,job} = yield* opened
    for (const [key, value] of choices) console.log(`@${key} = @${value}`)
    const states = new Map()
    const dispatch = dispatcher(plan, job, client, {
      progress: {load:key => states.get(key), save:(key, state) => states.set(key,structuredClone(state))},
      publish: (name, data) => console.log(`#${name}`, JSON.stringify(data)),
    })
    yield* Effect.promise(async () => {
      for (const start of plan.starts) {
        for await (const sample of samples(start, job.hosts.get(start.alias),job.public)) {
          console.log(`@${sample.source.join('#')}`, JSON.stringify(sample.data))
          await dispatch(sample)
        }
      }
    })
  })))
}
