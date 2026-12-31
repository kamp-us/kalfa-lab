import test from 'node:test'
import assert from 'node:assert/strict'
import { run } from './subject.mjs'

// The last two columns of each prepare row are expectations, not inputs:
// the journal that must record it and the book selected at that moment.
async function check(rows) {
  const actions = rows.map(row => row[0] === 'prepare' ? row.slice(0, 6) : row)
  const snapshots = await run(actions)
  assert.equal(snapshots.length, rows.length)
  const { books, flows } = snapshots[0]
  const prepared = { project: [], a1: [], a2: [], n1: [] }
  const received = { A: [], B: [], C: [], D: [] }
  assert.deepEqual(Object.keys(books).sort(), Object.keys(received).sort())
  assert.deepEqual(Object.keys(flows).sort(), Object.keys(prepared).sort())
  const uuids = [...Object.values(books), ...Object.values(flows)]
  assert.ok(uuids.every(uuid => typeof uuid === 'string' && uuid.length > 0))
  assert.equal(new Set(uuids).size, 8)

  const held = new Map()
  for (const [i, row] of rows.entries()) {
    let result = null
    if (row[0] === 'prepare') {
      const [, actor, , name, id, text, flow, book] = row
      const notebook = book === null ? null : books[book]
      const preparation = { id, actor, name, text, notebook }
      prepared[flow].push(preparation)
      result = book === null ? 'unbound' : preparation
      if (book !== null) held.set(id, { book, text })
    } else if (row[0] === 'send') {
      const [, id] = row
      const { book, text } = held.get(id)
      held.delete(id)
      result = { id: 7 + received[book].length, text }
      received[book].push({ id, text })
    }
    assert.deepEqual(snapshots[i], { result, books, flows, prepared, received },
      `after action ${i + 1}: ${JSON.stringify(actions[i])}`)
  }
}

test('Ada and Scout share project names, not actor identity or pending Saves', () => check([
  ['prepare', 'scout', 'project', 'notes', 's0', 'before binding', 'project', null],
  ['bind', 'a1', 'notes', 'D'],
  ['prepare', 'ada', 'project', 'notes', 'a0', 'no fallback', 'project', null],
  ['bind', 'project', 'notes', 'A'],
  ['prepare', 'ada', 'project', 'notes', 'a1', 'same text', 'project', 'A'],
  ['prepare', 'scout', 'project', 'notes', 's1', 'same text', 'project', 'A'],
  ['bind', 'project', 'notes', 'B'],
  ['prepare', 'scout', 'project', 'notes', 's2', 'new target', 'project', 'B'],
  ['represent', 'a2'],
  ['reopen'],
  ['prepare', 'ada', 'project', 'notes', 'a2', 'still shared', 'project', 'B'],
  ['send', 's2'],
  ['send', 's1'],
  ['reopen'],
  ['send', 'a2'],
  ['send', 'a1'],
]))

test('Ada and Noor keep separate personal names while sharing the project', () => check([
  ['bind', 'project', 'notes', 'A'],
  ['bind', 'a1', 'notes', 'B'],
  ['prepare', 'noor', 'personal', 'notes', 'n0', 'private only', 'n1', null],
  ['bind', 'n1', 'notes', 'C'],
  ['prepare', 'ada', 'personal', 'notes', 'ad', 'first flow', 'a1', 'B'],
  ['prepare', 'noor', 'project', 'notes', 'np', 'shared', 'project', 'A'],
  ['represent', 'a2'],
  ['prepare', 'ada', 'personal', 'notes', 'empty', 'no copy', 'a2', null],
  ['bind', 'a2', 'notes', 'D'],
  ['bind', 'project', 'notes', 'B'],
  ['reopen'],
  ['prepare', 'ada', 'personal', 'notes', 'moved', 'second flow', 'a2', 'D'],
  ['prepare', 'noor', 'personal', 'notes', 'nn', 'unchanged', 'n1', 'C'],
  ['prepare', 'ada', 'project', 'notes', 'ap', 'new shared', 'project', 'B'],
  ['bind', 'n1', 'notes', 'A'],
  ['send', 'ap'],
  ['send', 'ad'],
  ['represent', 'a1'],
  ['prepare', 'ada', 'personal', 'notes', 'back', 'first again', 'a1', 'B'],
  ['reopen'],
  ['send', 'moved'],
  ['send', 'np'],
  ['send', 'nn'],
  ['send', 'back'],
]))

test('two names can alias one notebook and then diverge without retargeting', () => check([
  ['bind', 'project', 'notes', 'C'],
  ['prepare', 'noor', 'project', 'other', 'missing', 'not notes', 'project', null],
  ['bind', 'project', 'other', 'C'],
  ['prepare', 'ada', 'project', 'other', 'old', '  keep spaces  ', 'project', 'C'],
  ['bind', 'project', 'other', 'D'],
  ['prepare', 'noor', 'project', 'notes', 'main', 'unchanged', 'project', 'C'],
  ['bind', 'project', 'notes', 'A'],
  ['reopen'],
  ['prepare', 'noor', 'project', 'other', 'new', 'other', 'project', 'D'],
  ['prepare', 'ada', 'project', 'notes', 'last', 'notes', 'project', 'A'],
  ['send', 'main'],
  ['send', 'new'],
  ['send', 'old'],
  ['send', 'last'],
]))
