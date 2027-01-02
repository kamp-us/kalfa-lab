import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { Effect } from 'effect'
import { observe } from './observer.mjs'

const [dir, phase, cut] = process.argv.slice(2)
observe(dir, cut)
const {live} = await import('../live.mjs')
const script = fileURLToPath(new URL('../../remind/remind.fab', import.meta.url))
const path = './exports/mix.wav'
await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const submit = yield* live(dir, script)
  if (phase === 'reopen') return
  const call = request => Effect.promise(() => submit(request))
  const line = text => call({op:'line', text})
  if (phase === 'start') {
    const started = yield* line('remind with { book: @mine } as today')
    assert.equal(started.kind, 'started')
  } else assert.equal(phase, 'next')
  const text = path + (phase === 'start' ? ': first' : ': second')
  const saved = yield* line(`@mine:save --text "${text}"`)
  assert.equal(saved.kind, 'saved')
  assert.equal(saved.id, phase === 'start' ? 7 : 8)
  assert.equal((yield* call({op:'scan', path})).kind, 'scan')
})))
