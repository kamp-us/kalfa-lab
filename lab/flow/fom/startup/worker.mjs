import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { checkpoints } from '../../host.ts'
import { openFile } from '../demo/main.mjs'
import { dispatcher } from '../demo/session.mjs'

const [, , dir, input] = process.argv
const {args, comment} = JSON.parse(input)
const path = join(process.env.FABSH_LAB_ROOT, 'examples/overnight/configured/overnight.fab')
const flags = Object.entries(args).map(([key, value]) => `--${key} ${JSON.stringify(value)}`)
const caller = `overnight ${flags.join(' ')} as night`

let opened = false
try {
  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const {plan, job, client} = yield* openFile(dir, path, caller)
    opened = true
    const progress = join(dir, 'progress')
    mkdirSync(progress, {recursive:true})
    const dispatch = dispatcher(plan, job, client, {progress:checkpoints(progress), publish() {}})
    if (comment) {
      const {revision, body} = comment
      const host = job.hosts.get('pr')
      yield* host.call('send', randomUUID(), 'receive', {id:randomUUID(), url:'local', revision, body})
    }
    yield* Effect.promise(() => dispatch())
  })))
} catch (error) {
  if (opened || !error.message?.includes('Startup arguments changed for ')) throw error
}
// Leave stdout available to the actual room; fd 3 carries just the open result.
writeFileSync(3, JSON.stringify(opened))
