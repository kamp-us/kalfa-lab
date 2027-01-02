import { randomUUID } from 'node:crypto'
import { Effect } from 'effect'

// These rooms present one change at a time. Read the committed occurrence,
// including its durable identity, rather than constructing one from the input.
export async function scan(host, input) {
  const before = await Effect.runPromise(host.log)
  const matched = await Effect.runPromise(host.call('send', randomUUID(), 'scan', input))
  const {events} = await Effect.runPromise(host.log)
  const emitted = events.slice(before.events.length)
  if (emitted.length !== Number(matched) || (matched && emitted[0].source[1] !== 'scanned')) {
    throw Error('Watch reply and committed scans disagree')
  }
  return emitted[0]
}
