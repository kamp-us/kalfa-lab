// One real process per attempt. The parent reads the trace only after exit.
import { appendFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Session } from 'node:inspector/promises'
import { Effect } from 'effect'
import { comment, patch, verify } from '../replay.mjs'

const [directory, phase, edit] = process.argv.slice(2)
const trace = (kind, value) => appendFileSync(join(directory, 'trace'), JSON.stringify([kind, value]) + '\n')
const another = { ...comment, id: 'second', revision: 'different revision' }
const item = { receive: comment, before: another, after: { ...another, id: 'third', body: 'Please fix this' } }[phase]
const text = edit === 'revision' ? readFileSync(new URL('./overnight.fab', import.meta.url), 'utf8')
  .replace('$comment.id', '$comment.revision') : undefined
// Count actual calls in the child, independently of the runner's mapped callback.
// Only profile reopens. An intentional exit won't flush a coverage result.
const profile = new Session()
if (phase === 'resume') {
  profile.connect()
  await profile.post('Profiler.enable')
  await profile.post('Profiler.startPreciseCoverage', { callCount: true })
}
// Import under coverage so an unused evaluator is reported with count zero.
const { NeedsDecision, start } = await import('./overnight.ts')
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
if (phase === 'resume') {
  const { result: coverage } = await profile.post('Profiler.takePreciseCoverage')
  profile.disconnect()
  const url = new URL('./fom.ts', import.meta.url).href
  const runner = coverage.find(script => script.url === url)
  const counts = runner?.functions.filter(fn => fn.functionName === 'evaluateMapping').map(fn => fn.ranges[0].count)
  if (counts?.length !== 1) throw new Error('Missing or ambiguous evaluator coverage')
  trace('evaluations', counts[0])
}
trace('return', result)
