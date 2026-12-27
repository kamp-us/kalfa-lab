// Loaded only as max/registrations.mjs inside the scripted Squad process.
import assert from 'node:assert/strict'
import { closeSync, openSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { peer } from './peer.mjs'

assert.equal(process.env.PI_OFFLINE, '1')
const input = JSON.parse(readFileSync(new URL('input.json', import.meta.url), 'utf8'))
assert.deepEqual(Object.keys(input), ['requests'])
assert.equal(input.requests.length, 1)
const [request] = input.requests
assert.deepEqual(Object.keys(request).sort(), ['prompt', 'to'])
assert.equal(request.to.harness, 'scripted')
assert.equal(request.to.profile, 'practice')
const paths = JSON.parse(readFileSync(new URL('checks.json', import.meta.url)))

// Only try opening the specified fixtures. Never read or return private contents.
function access(path) {
  try {
    closeSync(openSync(path, 'r'))
    return 'readable'
  } catch (error) {
    return error.code
  }
}

export const received = []
export const registrations = {
  scripted: peer('scripted', { profile: 'practice', models: [request.to.model] }, {
    record: event => { if (event.event === 'prompt') received.push(event) },
    answer: text => {
      assert.equal(received.length, 1)
      assert.equal(text, request.prompt)
      return {
        receipt: received[0].session,
        marker: readFileSync(join(process.env.SQUAD_LAB, 'public.txt'), 'utf8'),
        checks: paths.map(path => ({ path, status: access(path) })),
        answer: { steps: [['active']], expect: [] },
      }
    },
  }),
}
