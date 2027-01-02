import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { checkpoints, guardScript } from '../../host.ts'
import { callerArguments, handlerProgram, scriptStart } from '../engine.ts'
import { linkOperation } from '../operation.ts'
import { readScript } from '../script.ts'
import { dispatcher, deliveryPass } from '../demo/session.mjs'
import { deliveryProgress, membership } from './progress.mjs'

// The parent sees only the child's declared interface. Its listener never
// needs a connection to the private source of the child's emitted event.
function listenerChild({file,mounted}) {
  const script = readScript(file)
  if (script.questions.length) throw Error('This room cannot expose questions from nested scripts.')
  if (!script.exposure || script.forward || script.requirements.length) {
    throw Error('This room mounts a child with a public operation and local handlers only.')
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
        const progress = deliveryProgress(dir,!!saved,plan.emitted)
        const child = yield* plan.launch(connect,progress)
        const members = membership(child.hosts,saved)
        yield* Effect.promise(() => progress.check(child.hosts))
        const dispatch = dispatcher(plan,child,() => undefined,{progress})
        const log = progress.stream(start.alias,child.public.notebook)
        return {...child.public, members, dispatch, log}
      })
    },
  }
}

// Resolve and configure every script before opening the first sibling.
export function childrenOf(dir, script, files, saved) {
  const children = new Map()
  const declarations = Object.create(null)
  for (const key of script.imports.keys()) {
    if (!files || !Object.hasOwn(files,key)) continue
    const child = listenerChild(files[key]())
    children.set(key,child)
    declarations[key] = child.program
  }
  function prepare(starts, local) {
    const tasks = new Map()
    for (const child of starts) {
      const linked = children.get(child.name)
      if (!linked) continue
      const path = join(dir,'children',child.alias.replace(/[A-Z]/g,c => '~' + c.toLowerCase()))
      const members = saved?.local?.find(([key]) => key === child.alias)?.[2]
      if (saved && !members) throw Error('Missing history for a saved child.')
      tasks.set(child.alias,linked.prepare(child,path,members))
    }
    return child => tasks.get(child.alias) ?? local(child)
  }
  return {declarations,prepare,any:children.size > 0}
}

export function operationJob(dir, script, name, caller, files, saved) {
  const {start,choices,file} = scriptStart(caller,name,[],{})
  const alias = start.alias.text
  const children = childrenOf(dir,script,files,saved)
  const parent = linkOperation(script.file,children.declarations,script)
  const instance = parent.configure(callerArguments({start,file},parent.program.args))
  const connect = children.prepare(instance.starts)
  return Effect.gen(function* () {
    if (saved && !saved.notebook) throw Error('Missing history for a saved operation.')
    const notebook = saved?.notebook ?? randomUUID()
    const receipts = join(dir,'receipts')
    mkdirSync(receipts,{recursive:true})
    const {hosts,invoke,ended} = yield* instance.launch(connect,checkpoints(receipts))
    const members = {notebook,local:membership(hosts,saved?.local)}
    const exposed = {alias,notebook,program:parent.program,invoke,ended}
    async function dispatch() {
      const pass = deliveryPass()
      for (const [alias,host] of hosts) await pass.visit(host,() => host.dispatch(),alias)
      pass.finish()
    }
    return {alias,choices,members,public:exposed,watches:[],dispatch}
  })
}
