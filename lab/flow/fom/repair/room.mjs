import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { checkpoints, connectNative, guardScript, nativeCaller } from '../../host.ts'
import { linkOperation } from '../operation.ts'
import { programs, NeedsDecision } from '../overnight.ts'

// Keep the same patch maker in both rooms. Only the public Repair changes.
export function repairRoom(dir, services, child) {
  const entries = programs(services)
  const declarations = Object.fromEntries(Object.entries(entries).map(([key, entry]) => [key,entry.program]))
  const native = (folder, alias, entry) => connectNative(folder, alias, entry).pipe(
    Effect.map(host => ({...host, invoke:nativeCaller(host, NeedsDecision, services)})),
  )
  const direct = ({name,alias}) => native(dir,alias,entries[name])
  if (!child) return {declarations,connect:direct}

  let script
  try { script = linkOperation(child, {patcher:entries.repair.program}) }
  catch (error) { throw Object.assign(error,{sourcePath:child.path}) }
  declarations.repair = script.program
  const connect = start => {
    if (start.name !== 'repair') return direct(start)
    return Effect.gen(function* () {
      const {alias} = start
      const folder = join(dir,'children',alias.replace(/[A-Z]/g,c => '~' + c.toLowerCase()))
      guardScript(folder,JSON.stringify([child.path,child.text]))
      const identity = checkpoints(folder)
      let notebook = identity.load('identity')
      if (!notebook) {
        notebook = randomUUID()
        identity.save('identity',notebook)
      }
      const receipts = join(folder,'receipts')
      mkdirSync(receipts,{recursive:true})
      const operation = yield* script.launch(
        inner => native(folder,inner.alias,entries.repair),
        checkpoints(receipts),
      )
      return {alias,notebook,invoke:operation.invoke,log:Effect.succeed({events:[]})}
    })
  }
  return {declarations,connect}
}
