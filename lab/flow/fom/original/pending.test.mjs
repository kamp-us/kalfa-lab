import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { resume, submit } from './submissions.ts'

const unknown = { kind: 'unknown' }
const rejected = { kind: 'notAccepted' }
const ok = id => ({ kind: 'success', value: { id, text: 'check src/cart.ts' } })
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), 'caller-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const sends = [], checks = []
  let mine = 'A'
  const io = {
    identify: name => { assert.equal(name, 'mine'); return mine },
    async send(request) { sends.push(structuredClone(request)); return unknown },
    async lookup(request) { checks.push(['current', request]); return unknown },
    async lookupOriginal(request) { checks.push(['original', request]); return unknown },
  }
  return { sends, checks, io, move: () => { mine = 'B' },
    save: (actor = 'Ada') => submit(dir, actor, 'check src/cart.ts', io),
    check: (actor = 'Ada') => resume(dir, actor, io) }
}

test('the first lookup after an interrupted send uses the full original request', async t => {
  const { save, check, move, io, checks } = setup(t)
  let original
  io.send = async request => { original = structuredClone(request); throw new Error('stop') }
  await assert.rejects(save(), /stop/)
  move()
  assert.deepEqual(await check('Scout'), [])
  assert.deepEqual(checks, [])
  io.send = async request => { checks.push(['resent', request]); return unknown }
  const row = { request: original, outcome: unknown }
  assert.deepEqual(await check(), [row])
  assert.deepEqual(checks, [['original', original]])
  delete io.lookupOriginal
  assert.deepEqual(await check(), [row])
  assert.deepEqual(checks, [['original', original]])
})

test('a later unavailable request cannot erase the earlier answer or another caller', async t => {
  const { save, check, move, sends, checks, io } = setup(t)
  const a = await save(), other = await save('Noor'), b = await save()
  assert.equal(new Set(sends.map(r => r.id)).size, 3)
  move()
  io.lookupOriginal = async r => {
    checks.push(r)
    return r.id === a.request.id ? ok(7) : rejected
  }
  assert.deepEqual(await check(), [{ ...a, outcome: ok(7) }, { ...b, outcome: rejected }])
  assert.deepEqual(checks, [a.request, b.request])
  assert.deepEqual(await check(), [{ ...b, outcome: rejected }])
  assert.deepEqual(await check('Noor'), [{ ...other, outcome: rejected }])
  assert.deepEqual(checks, [a.request, b.request, b.request, other.request])
  assert.equal(sends.length, 3)
})

test('a missing answer does not block a later identical Save or turn a refusal into a retry', async t => {
  const { save, check, move, sends, checks, io } = setup(t)
  const a = await save()
  move()
  const b = await save()
  assert.notEqual(a.request.id, b.request.id)
  io.lookup = async r => { checks.push(['current', r]); return ok(7) }
  assert.deepEqual(await check(), [a, { ...b, outcome: ok(7) }])
  assert.deepEqual(checks, [['original', a.request], ['current', b.request]])
  const refusal = { kind: 'failure', error: new Error('declined') }
  io.lookupOriginal = async r => { checks.push(['original', r]); return refusal }
  assert.deepEqual(await check(), [{ ...a, outcome: refusal }])
  assert.deepEqual(await check(), [])
  assert.equal(checks.length, 3)
  assert.deepEqual(checks.at(-1), ['original', a.request])
  assert.deepEqual(sends, [a.request, b.request])
})

test('an interruption halfway through checking two requests leaves both checkable', async t => {
  const { save, check, sends, io } = setup(t)
  const a = await save(), b = await save()
  io.lookup = async r => {
    if (r.id === b.request.id) throw new Error('stop')
    return ok(7)
  }
  await assert.rejects(check(), /stop/)
  io.lookup = async r => ok(r.id === a.request.id ? 7 : 8)
  assert.deepEqual(await check(), [{ ...a, outcome: ok(7) }, { ...b, outcome: ok(8) }])
  assert.deepEqual(await check(), [])
  assert.equal(sends.length, 2)
})
