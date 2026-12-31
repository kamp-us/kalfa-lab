import test from 'node:test'
import assert from 'node:assert/strict'
import { run } from './subject.mjs'

// The caller chooses a scope; the test specifies the exact expected flow and book.
const prepare = (actor, flow, name, id, book, text = id) => ({
  action: ['prepare', actor, flow === 'project' ? 'project' : 'personal', name, id, text], flow, book,
})

async function check(...steps) {
  const actions = steps.map(step => step.action ?? step)
  const trace = await run(actions)
  assert.equal(trace.length, actions.length)
  const { flows, books } = trace[0]
  const prepared = { project: [], a1: [], a2: [], n1: [] }
  const received = { A: [], B: [], C: [], D: [] }
  const addresses = [...Object.keys(prepared).map(k => flows[k]), ...Object.keys(received).map(k => books[k])]
  assert.ok(addresses.every(id => typeof id === 'string' && id.length > 0))
  assert.equal(new Set(addresses).size, 8)
  const held = new Map()
  for (const [i, action] of actions.entries()) {
    let result = null
    if (action[0] === 'prepare') {
      const [, actor, , name, id, text] = action
      const { flow, book } = steps[i]
      const row = { id, actor, name, text, notebook: book === null ? null : books[book] }
      prepared[flow].push(row)
      if (book !== null) held.set(id, { book, text })
      result = book === null ? 'unbound' : row
    } else if (action[0] === 'send') {
      const id = action[1], request = held.get(id)
      result = 'unbound'
      if (request) {
        const { book, text } = request
        result = { id: 7 + received[book].length, text }
        received[book].push({ id, text })
        held.delete(id)
      }
    }
    assert.deepEqual(trace[i], { result, flows, books, prepared, received }, `step ${i}: ${action}`)
  }
}

test('equal replies still require the right journals; old sends cannot undo project moves', () => check(
  ['bind', 'project', 'notes', 'A'], ['bind', 'project', 'other', 'B'],
  prepare('ada', 'project', 'notes', 'first', 'A', 'same'),
  prepare('scout', 'project', 'other', 'second', 'B', 'same'),
  ['bind', 'project', 'notes', 'C'], ['bind', 'project', 'other', 'D'],
  ['send', 'second'], prepare('scout', 'project', 'other', 'new-other', 'D'),
  ['send', 'first'], prepare('ada', 'project', 'notes', 'new-notes', 'C'),
  prepare('scout', 'project', 'notes', 'shared', 'C'),
  ['send', 'shared'], ['send', 'new-notes'], ['send', 'new-other'],
))

test('personal requests survive representation changes and reopen, without moving Noor', () => check(
  ['bind', 'a1', 'notes', 'A'], ['bind', 'a2', 'notes', 'B'], ['bind', 'n1', 'notes', 'C'],
  prepare('ada', 'a1', 'notes', 'one', 'A'), prepare('noor', 'n1', 'notes', 'noor', 'C'),
  ['represent', 'a2'], ['reopen'], ['send', 'one'],
  prepare('ada', 'a2', 'notes', 'two', 'B'),
  ['bind', 'n1', 'notes', 'D'], ['send', 'noor'], prepare('noor', 'n1', 'notes', 'new', 'D'),
  ['represent', 'a1'], ['send', 'two'], prepare('ada', 'a1', 'notes', 'back', 'A'),
  ['send', 'new'], ['send', 'back'],
))

test('unbound project saves stay inert beside pending work, even after binding', () => check(
  ['bind', 'a1', 'notes', 'A'], ['bind', 'project', 'other', 'B'],
  prepare('ada', 'project', 'other', 'good', 'B'), ['send', 'good'],
  prepare('scout', 'project', 'other', 'held', 'B'),
  prepare('ada', 'project', 'notes', 'missing', null), ['send', 'missing'],
  prepare('scout', 'project', 'notes', 'absent', null),
  ['bind', 'project', 'notes', 'C'], ['send', 'absent'], ['send', 'missing'], ['send', 'absent'],
  prepare('scout', 'project', 'notes', 'bound', 'C'), ['send', 'bound'],
  ['reopen'], ['send', 'missing'], ['send', 'absent'], ['send', 'held'],
))

test('unbound personal other cannot fall back to project or to a later binding', () => check(
  ['bind', 'project', 'other', 'A'], ['bind', 'a1', 'notes', 'B'],
  prepare('ada', 'project', 'other', 'published', 'A'), ['send', 'published'],
  prepare('ada', 'a1', 'notes', 'private', 'B'),
  prepare('ada', 'a1', 'other', 'empty', null), prepare('noor', 'n1', 'other', 'none', null),
  ['send', 'none'], ['bind', 'a1', 'other', 'C'], ['bind', 'n1', 'other', 'D'],
  ['send', 'empty'], ['send', 'none'], ['send', 'empty'],
  prepare('ada', 'a1', 'other', 'old', 'C'), ['bind', 'a1', 'other', 'B'],
  ['send', 'old'], prepare('ada', 'a1', 'other', 'fresh', 'B'), ['send', 'fresh'],
  ['reopen'], ['send', 'empty'], ['send', 'none'], ['send', 'private'],
))

test('after personal success a new representative inherits neither Ada nor project notes', () => check(
  ['bind', 'a1', 'notes', 'A'], ['bind', 'project', 'notes', 'B'],
  prepare('ada', 'a1', 'notes', 'original', 'A'), ['send', 'original'],
  prepare('noor', 'project', 'notes', 'waiting', 'B'), ['represent', 'a2'],
  prepare('ada', 'a2', 'notes', 'unassigned', null), ['send', 'unassigned'],
  ['bind', 'a2', 'notes', 'C'], ['send', 'unassigned'],
  prepare('ada', 'a2', 'notes', 'moved', 'C'), ['bind', 'a2', 'notes', 'D'],
  ['send', 'moved'], prepare('ada', 'a2', 'notes', 'latest', 'D'), ['send', 'latest'],
  ['bind', 'project', 'notes', 'A'], ['reopen'], ['send', 'unassigned'], ['send', 'waiting'],
  prepare('noor', 'project', 'notes', 'later', 'A'), ['send', 'later'],
))

test('project other stays unbound despite successful notes and a personal other', () => check(
  ['bind', 'n1', 'other', 'D'], ['bind', 'project', 'notes', 'A'],
  prepare('noor', 'project', 'notes', 'ok', 'A'), ['send', 'ok'],
  prepare('ada', 'project', 'notes', 'queued', 'A'),
  prepare('noor', 'project', 'other', 'no-target', null), ['send', 'no-target'],
  prepare('scout', 'project', 'other', 'not-held', null),
  ['bind', 'project', 'other', 'B'], ['send', 'not-held'], ['send', 'no-target'],
  ['reopen'], ['send', 'not-held'], ['send', 'no-target'], ['send', 'queued'],
))
