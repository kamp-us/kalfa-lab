import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { checkpoints, guardScript } from '../../host.ts'
import { callerArguments, handlerProgram, scriptStart } from '../engine.ts'
import { linkOperation } from '../operation.ts'
import { readScript } from '../script.ts'
import { dispatcher } from '../demo/session.mjs'
import { deliveryProgress, membership } from './progress.mjs'

// The child owns its listeners. The parent sees only a normal operation
// connection, not the child's private events or the Programs that emit them.
function listenerChild({file,mounted}) {
  const script = readScript(file)
  if (!script.exposure || script.forward || script.requirements.length) {
    throw Error('This room mounts a child with a public operation and private handlers only.')
  }
  const linked = handlerProgram(script,mounted.declarations)
  const local = mounted.room()
  return {
    program:linked.program,
    prepare(start, dir, saved) {
      const plan = linked.configure(start.args,start.alias)
      const connect = local.prepare(plan.starts,dir)
      return Effect.gen(function* () {
        guardScript(dir,JSON.stringify([file.path,file.text]),plan.startup)
        const progress = deliveryProgress(dir,!!saved)
        const child = yield* plan.launch(connect)
        const members = membership(child.hosts,saved)
        yield* Effect.promise(() => progress.check(child.hosts))
        const dispatch = dispatcher(plan,child,() => undefined,{progress})
        return {...child.public, members, dispatch}
      })
    },
  }
}

export function operationJob(dir, script, name, caller, files, saved) {
  const {start,choices,file} = scriptStart(caller,name,[],{})
  const alias = start.alias.text
  const children = new Map()
  const declarations = Object.create(null)
  for (const key of script.imports.keys()) {
    if (!Object.hasOwn(files,key)) continue
    const child = listenerChild(files[key]())
    children.set(key,child)
    declarations[key] = child.program
  }
  const parent = linkOperation(script.file,declarations,script)
  const instance = parent.configure(callerArguments({start,file},parent.program.args))
  const tasks = new Map(instance.starts.map(child => {
    const path = join(dir,'children',child.alias.replace(/[A-Z]/g,c => '~' + c.toLowerCase()))
    const members = saved?.local?.find(([key]) => key === child.alias)?.[2]
    if (saved && (!members || !saved.notebook)) throw Error('Missing history for a saved child.')
    return [child.alias,children.get(child.name).prepare(child,path,members)]
  }))
  return Effect.gen(function* () {
    const notebook = saved?.notebook ?? randomUUID()
    const receipts = join(dir,'receipts')
    mkdirSync(receipts,{recursive:true})
    const {hosts,invoke} = yield* instance.launch(child => tasks.get(child.alias),checkpoints(receipts))
    const members = {notebook,local:membership(hosts,saved?.local)}
    const exposed = {alias,notebook,program:parent.program,invoke}
    async function dispatch() {
      for (const host of hosts.values()) await host.dispatch()
    }
    return {alias,choices,members,public:exposed,watches:[],dispatch}
  })
}
