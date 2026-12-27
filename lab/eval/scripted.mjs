// Only loaded as max/registrations.mjs in a disposable, offline Squad rehearsal.
import { peer } from './peer.mjs'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
assert.equal(process.env.PI_OFFLINE, '1')
const { models, answers } = JSON.parse(readFileSync(new URL('input.json', import.meta.url)))
export const received = []
export const registrations = {
  scripted: peer('scripted', { profile: 'practice', models }, {
    record: event => { if (event.event === 'prompt') received.push(event) },
    // Echo the receiving session through the actual reply, not from the sender's index.
    answer: () => ({ receipt: received.at(-1).session, answer: answers.shift() }),
  }),
}
