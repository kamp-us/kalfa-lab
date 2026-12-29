import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { start } from './host.ts'
import { comment, prepare, verify } from './replay.mjs'

const [, , dir, phase] = process.argv
const log = (...row) => appendFileSync(join(dir, 'trace'), JSON.stringify(row) + '\n')
const next = { ...comment, id: 'second', revision: 'different revision' }
const item = phase === 'receive' ? comment : phase === 'another' ? next : undefined
const result = await start(dir, item, {
  prepare(input) {
    log('repair', input)
    return prepare(input)
  },
  inspect(proposal) {
    log('checks', proposal)
    return Effect.sync(() => verify(proposal))
  },
  observe(kind, request, outcome) {
    log(kind, request, outcome)
    // The Program has returned to the adapter. The flow hasn't seen the reply yet.
    if (phase === 'receive' && request.target[0] === 'repair' && outcome.kind === 'success') process.exit(17)
    if (phase === 'resume' && request.target[0] === 'checks' && outcome.kind === 'success') process.exit(18)
    if (phase === 'another' && request.target[0] === 'repair' && outcome.kind === 'failure') process.exit(19)
  },
})
log('return', result)
