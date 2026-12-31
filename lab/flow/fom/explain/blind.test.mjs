import test from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { readFileSync } from 'node:fs'
import { record, inspect } from './record.ts'
import { Editor } from '../original/editor.mjs'
import { Notes, InvalidNote } from '../../../../examples/notes/whole/Notes.ts'

const text = readFileSync(new URL('../original/draft.fab', import.meta.url), 'utf8')
const catalog = { editor: Editor, mine: Notes }, path = 'draft.fab'
const lost = { kind: 'unknown' }, no = { kind: 'notAccepted' }, ok = { kind: 'success', value: true }
const saved = { kind: 'success', value: { id: 7, text: 'hi' } }
const refused = () => ({ kind: 'failure', error: new InvalidNote() })
const W = ['waiting'], S = ['success', 'waiting'], F = ['refusal', 'waiting']

function rig(id = 'e1', shift = 0, store = new Map()) {
  const file = { path, text: '\n'.repeat(shift) + text }, ids = []
  const event = { id, source: ['editor', 'submitted'], data: { id: 'd', text: ' ' } }
  const load = key => store.has(key) ? JSON.parse(store.get(key)) : undefined
  const read = () => inspect(id, { load })
  const loc = (line, column) => ({ _tag: 'repo', path, line: line + shift, column })
  const view = states => ({ occurrence: id, calls: states.map((kind, i) => {
    const bad = states[0] === 'refusal'
    return { id: ids[i], notebook: i ? 'E' : 'A',
      target: i ? ['editor', bad ? 'markInvalid' : 'markSaved'] : ['mine', 'save'],
      location: !i ? loc(3, 13) : bad ? loc(9, 8) : loc(5, 13),
      outcome: kind === 'refusal' ? { kind, tag: 'InvalidNote', handler: loc(7, 3) } : { kind } }
  }) })
  assert.equal(read(), undefined)
  // Each plan entry describes the transport, committed view at contact, and actual reply.
  async function step(after, plan = [], { mine = 'A', original, change, skip } = {}) {
    const contacts = [], writes = [], prior = read(), snapshot = structuredClone(prior)
    const contact = method => async request => {
      if (method === 'send') ids[Number(request.notebook === 'E')] ??= request.id
      const n = contacts.push([method, structuredClone(request), read()])
      return plan[n - 1]?.[2] ?? lost
    }
    const io = { load, identify: name => ({ editor: 'E', mine })[name], mapped() {},
      save(key, value) { store.set(key, JSON.stringify(value)); writes.push([key, read()]) },
      send: contact('send'), lookup: contact('lookup'), ...(original && { lookupOriginal: contact('lookupOriginal') }) }
    const run = () => record({ ...file, ...change }, catalog, skip ? { ...event, source: ['editor', 'other'] } : event, io)
    if (change) await assert.rejects(run)
    else if (skip) await run()
    else assert.equal(await run(), after[1] === 'success' ? 'done' : 'pending')
    assert.deepEqual(prior, snapshot)
    assert.deepEqual(contacts, plan.map(([method, before]) => {
      const state = view(before), { id, notebook, target } = state.calls.at(-1)
      assert.ok(typeof id === 'string' && id.length > 0)
      const input = before.length === 1 ? { text: ' ' } : before[0] === 'refusal' ? { draftId: 'd' } : { draftId: 'd', noteId: 7 }
      return [method, { id, notebook, target, input }, state]
    }))
    const final = after ? view(after) : snapshot
    assert.deepEqual(read(), final)
    if (change || skip) assert.deepEqual(writes, [])
    const allowed = [snapshot, ...plan.map(([, before]) => view(before)), final]
    for (const [key, state] of writes) {
      assert.equal(key, id)
      assert.ok(allowed.some(v => isDeepStrictEqual(v, state)), 'uncommitted intermediate outcome')
    }
    if (final) {
      let delivered
      const copy = inspect(id, { load(key) { return delivered = load(key) } })
      const raw = JSON.stringify(delivered)
      Reflect.set(copy.calls[0].target, 0, 'edited')
      assert.equal(JSON.stringify(delivered), raw)
      assert.deepEqual(read(), final)
    }
  }
  return step
}

test('same draft, independent answers; only the moved recipient needs original lookup', async () => {
  const store = new Map(), a = rig('e1', 0, store)
  await a(W, [['send', W, lost]])
  const b = rig('e2', 0, store)
  await b(F, [['send', W, refused()], ['send', F, lost]])
  await b(F, [['lookup', F, lost]])
  await a(W, [], { mine: 'B' })
  await a(W, [['lookupOriginal', W, no]], { mine: 'B', original: true })
  await a(S, [['lookupOriginal', W, saved], ['send', S, lost]], { mine: 'B', original: true })
  await b(['refusal', 'success'], [['lookup', F, ok]], { mine: 'B' })
  await a(['success', 'success'], [['lookup', S, ok]], { mine: 'B' })
  await a(['success', 'success'])
})

test('only send can grant a retry; lookup refusal uses shifted source locations', async () => {
  const step = rig('e1', 3)
  await step(null, [], { skip: true })
  await step(['retry'], [['send', W, no]])
  await step(W, [['send', W, lost]])
  await step(W, [['lookup', W, no]])
  await step(null, [], { change: { path: 'other.fab' } })
  await step(null, [], { change: { text } })
  await step(['refusal', 'retry'], [['lookup', W, refused()], ['send', F, no]])
  await step(['refusal', 'success'], [['send', F, ok]])
})

test('direct success never carries a handler, even for blank input', async () => {
  await rig()(['success', 'success'], [['send', W, saved], ['send', S, ok]])
})
