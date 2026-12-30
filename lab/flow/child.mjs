import assert from 'node:assert/strict'
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { start } from './host.ts'
import { NeedsDecision } from './overnight.ts'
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
    if (outcome.kind === 'failure') assert.ok(outcome.error instanceof NeedsDecision)
    if (request.target[1] === 'flag') assert.ok(request.input instanceof NeedsDecision)
    log(kind, request, outcome)
    // The Program has returned to the adapter. The flow hasn't seen the reply yet.
    if (phase === 'receive' && request.target[1] === 'propose' && outcome.kind === 'success') process.exit(17)
    if (phase === 'resume' && request.target[1] === 'verify' && outcome.kind === 'success') process.exit(18)
    if (phase === 'another' && request.target[1] === 'propose' && outcome.kind === 'failure') process.exit(19)
  },
})
log('return', result)
