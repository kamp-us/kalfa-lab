import test from 'node:test'
import assert from 'node:assert/strict'
import { run } from './subject.mjs'

async function check(actions) {
  const snapshots = await run(actions)
  assert.ok(Array.isArray(snapshots))
  assert.equal(snapshots.length, actions.length)
  const { books, flows } = snapshots[0]
  const prepared = { project: [], a1: [], a2: [], n1: [] }
  const received = { A: [], B: [], C: [], D: [] }
  assert.deepEqual(Object.keys(books).sort(), Object.keys(received).sort())
  assert.deepEqual(Object.keys(flows).sort(), Object.keys(prepared).sort())
  const ids = [...Object.values(books), ...Object.values(flows)]
  assert.ok(ids.every(id => typeof id === 'string' && id.length > 0))
  assert.equal(new Set(ids).size, 8)

  const personal = { ada: 'a1', noor: 'n1' }
  const bindings = { project: {}, a1: {}, a2: {}, n1: {} }
  const pending = new Map()
  for (const [index, action] of actions.entries()) {
    const [op, first, second, third, id, text] = action
    let result = null
    if (op === 'bind') {
      bindings[first][second] = third
    } else if (op === 'represent') {
      personal.ada = first
    } else if (op === 'prepare') {
      const flow = second === 'personal' ? personal[first] : 'project'
      const book = bindings[flow][third]
      const preparation = { id, actor: first, name: third, text, notebook: books[book] ?? null }
      prepared[flow].push(preparation)
      result = book ? preparation : 'unbound'
      if (book) pending.set(id, { book, text })
    } else if (op === 'send') {
      const held = pending.get(first)
      assert.ok(held, `no pending request for ${first}`)
      pending.delete(first)
      const calls = received[held.book]
      result = { id: 7 + calls.length, text: held.text }
      calls.push({ id: first, text: held.text })
    } else {
      assert.equal(op, 'reopen')
    }
    assert.deepEqual(snapshots[index], { result, books, flows, prepared, received },
      `snapshot ${index + 1}: ${JSON.stringify(action)}`)
  }
  assert.equal(pending.size, 0)
}

test('Ada and Scout share both project names but not Ada’s private binding', async () => {
  await check([
    ['bind', 'a1', 'notes', 'D'],
    ['prepare', 'ada', 'project', 'notes', 'p0', 'not private'],
    ['bind', 'project', 'notes', 'A'],
    ['prepare', 'scout', 'project', 'notes', 'p1', 'same text'],
    ['prepare', 'ada', 'project', 'notes', 'p2', 'same text'],
    ['prepare', 'scout', 'project', 'other', 'p3', 'no alias'],
    ['bind', 'project', 'other', 'B'],
    ['prepare', 'scout', 'project', 'other', 'p4', 'second name'],
    ['bind', 'project', 'notes', 'C'],
    ['prepare', 'ada', 'project', 'other', 'p5', 'still B'],
    ['prepare', 'scout', 'project', 'notes', 'p6', 'new for Scout'],
    ['prepare', 'ada', 'project', 'notes', 'p7', 'new for Ada'],
    ['prepare', 'ada', 'personal', 'notes', 'p8', 'private'],
    ['send', 'p7'], ['send', 'p2'], ['send', 'p5'], ['send', 'p1'],
    ['send', 'p6'], ['send', 'p4'], ['send', 'p8']
  ])
})

test('switching Ada’s personal flow preserves old requests and leaves Noor alone', async () => {
  await check([
    ['bind', 'project', 'notes', 'C'],
    ['bind', 'a1', 'notes', 'A'],
    ['bind', 'n1', 'notes', 'B'],
    ['prepare', 'ada', 'personal', 'notes', 'a1', 'before move'],
    ['prepare', 'noor', 'personal', 'notes', 'n1', 'before move'],
    ['represent', 'a2'],
    ['prepare', 'ada', 'personal', 'notes', 'a2', 'no inheritance'],
    ['prepare', 'noor', 'personal', 'notes', 'n2', 'while away'],
    ['bind', 'a2', 'notes', 'D'],
    ['prepare', 'ada', 'personal', 'notes', 'a3', 'away'],
    ['send', 'a1'], ['send', 'n2'],
    ['reopen'],
    ['prepare', 'ada', 'personal', 'notes', 'a4', 'still away'],
    ['prepare', 'noor', 'personal', 'notes', 'n3', 'still Noor'],
    ['send', 'n1'],
    ['represent', 'a1'],
    ['prepare', 'ada', 'personal', 'notes', 'a5', 'home again'],
    ['send', 'a3'],
    ['bind', 'a2', 'notes', 'B'],
    ['send', 'a4'], ['send', 'n3'], ['send', 'a5']
  ])
})

test('Ada and Noor share physical delivery order across names, flows and reopens', async () => {
  await check([
    ['prepare', 'noor', 'project', 'notes', 's0', 'not yet'],
    ['bind', 'project', 'notes', 'B'],
    ['bind', 'project', 'other', 'B'],
    ['bind', 'n1', 'other', 'B'],
    ['prepare', 'noor', 'project', 'notes', 's1', '  first prepared  '],
    ['prepare', 'ada', 'project', 'notes', 's2', 'first delivered'],
    ['prepare', 'noor', 'personal', 'other', 's3', 'private alias'],
    ['send', 's2'],
    ['reopen'],
    ['bind', 'project', 'notes', 'D'],
    ['prepare', 'ada', 'project', 'other', 's4', 'unchanged alias'],
    ['prepare', 'noor', 'project', 'notes', 's5', 'new shared target'],
    ['send', 's3'], ['send', 's5'],
    ['reopen'],
    ['prepare', 'ada', 'project', 'notes', 's6', 'still shared'],
    ['send', 's4'], ['send', 's1'], ['send', 's6']
  ])
})
