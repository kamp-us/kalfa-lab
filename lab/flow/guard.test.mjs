import assert from 'node:assert/strict'
import test from 'node:test'
import { Schema } from 'effect'
import { check } from './flow.ts'

// A matching wire alone doesn't establish a declared tagged error.
test('a schema shared at all three ends still needs an error tag', () => {
  const plan = error => {
    const signal = Schema.Struct({ revision: Schema.String })
    const leaf = input => ({ input, success: Schema.Boolean, error: Schema.Never })
    const route = { when: ['a','event'], call: ['a','start'], then: ['a','end'], onError: [error,'a','flag'] }
    const a = { events: { event: signal }, operations: {
      start: { input: signal, success: signal, error }, end: leaf(signal), flag: leaf(error),
    } }
    check(route, { a })
  }
  class Refused extends Schema.TaggedError()('Refused', {}) {}
  plan(Refused)
  assert.throws(() => plan(Schema.Struct({ reason: Schema.String })))
  assert.throws(() => plan(Schema.Never))
})
