// One real process per attempt. The parent reads the trace only after exit.
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Effect } from 'effect'
import { comment, patch, verify } from '../replay.mjs'
import { NeedsDecision, start } from './overnight.ts'

const [directory, phase, edit] = process.argv.slice(2)
const trace = (kind, value) => appendFileSync(join(directory, 'trace'), JSON.stringify([kind, value]) + '\n')
const another = { ...comment, id: 'second', revision: 'different revision' }
const item = { receive: comment, before: another, after: { ...another, id: 'third', body: 'Please fix this' } }[phase]
const text = edit === 'revision' ? readFileSync(new URL('./overnight.fab', import.meta.url), 'utf8')
  .replace('$comment.id', '$comment.revision') : undefined
const result = await start(directory, item, {
  prepare(input) {
    trace('repair', input)
    if (input.revision === comment.revision) return Effect.succeed(patch)
    const reason = input.body === comment.body ? 'No reviewed patch for this revision' : 'Missing context'
    return Effect.fail(new NeedsDecision({ reason }))
  },
  inspect: proposal => Effect.sync(() => verify(proposal)),
  received: flag => trace('flag', flag),
  mapped(value) {
    trace('map', value)
    if (phase === 'before') process.exit(17) // request not saved yet
  },
  observe(kind, request, outcome) {
    trace(kind, { request, outcome })
    if (phase === 'after' && request.target[1] === 'flag') process.exit(18) // Feedback answered; caller didn't hear
  },
}, text)
trace('return', result)
