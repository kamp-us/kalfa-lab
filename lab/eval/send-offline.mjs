// Runs in Squad's blank home with networking and subprocesses denied.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { dispatch } from './opus-max.mjs'
import { received } from './registrations.mjs'
import { same } from '../corne/libumutopia/Squad.ts'

assert.equal(process.env.PI_OFFLINE, '1')
const folder = join(process.env.SQUAD_LAB, 'empty')
const { requests } = JSON.parse(readFileSync(new URL('input.json', import.meta.url)))
const replies = []
for (const { to, prompt } of requests) {
  assert.equal(to.harness, 'scripted')
  assert.equal(to.profile, 'practice')
  const reply = await dispatch({ id: crypto.randomUUID(), folder, model: to }, () => prompt)
  assert(same(reply, to))
  assert.equal(reply.tools, 0)
  assert.equal(reply.end, 'end_turn')
  replies.push({ kind: 'answer', session: reply.session, text: reply.text })
}
process.stdout.write(JSON.stringify({ received, replies }))
