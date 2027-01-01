import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Program } from '@kalfa/program'
import { Schema as S } from 'effect'
import { checkScript } from '../overnight.ts'
import { compile } from '../fom.ts'
import { record, inspect } from '../explain/record.ts'

test('only Overnight requires its verification step', () => {
  const text = readFileSync(new URL('../overnight.fab', import.meta.url), 'utf8')
  const { plan } = checkScript(text, {})
  const without = source => source.replace('-> @verifier:verify', '')
  assert.doesNotThrow(() => compile(without(plan.handler), plan.catalog))
  assert.throws(() => checkScript(without(text), {}), /Overnight needs commented, propose, verify and flag/)
})

const value = S.Struct({ path: S.String, change: S.String })
class Blocked extends S.TaggedError('Blocked')('Blocked', { reason: S.String }) {}
const op = { input: value, success: value, error: S.Never }
const files = Program.make('Files', { args: {}, outputs: {}, events: { scanned: value },
  operations: { scan: op, review: op, announce: op, check: { ...op, error: Blocked } } })
const catalog = { files }

test('do not start a chain with a missing handler in the middle', () => {
  const text = 'on @files#scanned ( -> @files:scan -> @files:check -> @files:announce )'
  assert.throws(() => compile(text, catalog), /Unhandled Blocked from @files:check/)
})

test('the recorded trail identifies every pending site, even when the operation repeats', async () => {
  const names = ['scan', 'review', 'review', 'announce']
  const file = { path: 'mix.fab', text: `on @files#scanned (\n${names.map(n => `  -> @files:${n}`).join('\n')}\n)` }
  const data = { path: 'mix.wav', change: 'c1' }
  const event = { source: ['files','scanned'], id: 'export', data }
  for (const stop of [0, 1, 2, 3]) {
    const sent = [], checked = []
    let saved
    const answer = i => ({ kind: 'success', value: { ...data, change: `reply${i}` } })
    const reader = { load: () => JSON.parse(saved ?? 'null') }
    const reopen = () => record(file, catalog, event, {
      ...reader, identify: () => 'original', mapped: assert.fail,
      save: (_, entry) => { saved = JSON.stringify(entry) },
      send: async req => {
        const i = sent.push(structuredClone(req)) - 1
        return i === stop ? { kind: 'unknown' } : answer(i)
      },
      lookup: async req => { checked.push(req); return answer(stop) }
    })
    assert.equal(await reopen(), 'pending')
    const calls = () => inspect(event.id, reader).calls
    assert.deepEqual(calls().map(c => c.outcome.kind), [...Array(stop).fill('success'), 'waiting'])
    assert.deepEqual(sent.map(r => r.target[1]), names.slice(0, stop + 1))
    assert.equal(await reopen(), 'done')
    assert.equal(await reopen(), 'done')
    assert.deepEqual(checked, [sent[stop]])
    assert.deepEqual(sent.map(r => r.target[1]), names)
    assert.deepEqual(sent.map(r => r.input), [data, answer(0).value, answer(1).value, answer(2).value])
    assert.equal(new Set(sent.map(r => r.id)).size, names.length)
    assert.deepEqual(calls().map(c => [c.id, c.target, c.outcome.kind]), sent.map(r => [r.id, r.target, 'success']))
  }
})
