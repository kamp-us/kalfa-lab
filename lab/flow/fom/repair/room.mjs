import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { checkpoints, connectNative, guardScript, nativeCaller } from '../../host.ts'
import { linkOperation } from '../operation.ts'
import { programs, NeedsDecision } from '../overnight.ts'

// Keep the same patch maker in both rooms. Only the public Repair changes.
export function repairRoom(dir, services, child, entries = programs(services)) {
  const declarations = Object.fromEntries(Object.entries(entries).map(([key, entry]) => [key,entry.program]))
  const native = (folder, alias, entry, args) => connectNative(folder, alias, entry, args).pipe(
    Effect.map(host => ({...host, invoke:nativeCaller(host, NeedsDecision, services)})),
  )
  const direct = ({name,alias,args}) => native(dir,alias,entries[name],args)
  if (!child) return {declarations,connect:direct}

  let script
  try { script = linkOperation(child, {patcher:entries.repair.program}) }
  catch (error) { throw Object.assign(error,{sourcePath:child.path}) }
  declarations.repair = script.program
  // Check all child starts before the caller opens even the first sibling.
  function prepare(starts) {
    const configured = new Map(starts.filter(start => start.name === 'repair')
      .map(start => [start.alias,script.configure(start.args)]))
    return start => connect(start,configured.get(start.alias))
  }
  const connect = (start,prepared) => {
    if (start.name !== 'repair') return direct(start)
    return Effect.gen(function* () {
      const {alias} = start
      const folder = join(dir,'children',alias.replace(/[A-Z]/g,c => '~' + c.toLowerCase()))
      const instance = prepared ?? script.configure(start.args)
      guardScript(folder,JSON.stringify([child.path,child.text]),instance.encoded)
      const identity = checkpoints(folder)
      let notebook = identity.load('identity')
      if (!notebook) {
        notebook = randomUUID()
        identity.save('identity',notebook)
      }
      const receipts = join(folder,'receipts')
      mkdirSync(receipts,{recursive:true})
      const operation = yield* instance.launch(
        inner => native(folder,inner.alias,entries.repair,inner.args),
        checkpoints(receipts),
      )
      return {alias,notebook,invoke:operation.invoke,log:Effect.succeed({events:[]})}
    })
  }
  return {declarations,connect,prepare}
}
