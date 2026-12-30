import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { inspect } from './study.ts'
import { matches, together } from './watch.laws.mjs'

const read = name => readFileSync(new URL(name, import.meta.url), 'utf8')
const source = read('caller.fab')
const wrapper = read('watch_request.fab')
const reviews = 'watch_reviews', pushes = 'watch_pushes'
const both = [reviews, pushes]
const need = operation => ({ role: 'changes', operation })
const room = (operation, offers) => new Map([
  ['local_listener', { offers }],
  ['watch_request', wrapper],
  ['watch', { needs: [need(operation)] }],
])

// The host records sends. Each listener records its own identity at entry,
// not the alias on the sender's receipt. All listeners share one job log.
function observe() {
  const entries = []
  return {
    entries,
    job(id, offers = both) {
      const record = { opened: [], started: [], sent: [] }
      const receive = listener => call => entries.push({ id, listener, call: structuredClone(call) })
      const project = new Map([['changes', { offers, receive: receive('project') }]])
      const host = {
        start(path) { record.started.push([...path]) },
        open(alias) { record.opened.push(alias); return receive(alias) },
        send(provider, call) { record.sent.push({ provider, call: structuredClone(call) }) },
      }
      return { record, project, host }
    },
  }
}

const expected = (operation, trial, normal) => [
  { ...need(operation), path: ['trial', 'w'], provider: trial },
  { ...need(operation), path: ['normal', 'w'], provider: normal },
]
const calls = uses => uses.map(({ provider, ...use }) => ({
  provider, call: { ...use, request: use.path[0] === 'trial' ? 41 : 42 },
}))
const receipts = (id, uses) => calls(uses).map(({ provider, call }) => ({
  id, listener: provider ?? 'project', call,
}))

test('one wrapper, two watches: move only the explicit choice, then change only the leaf', t => {
  const log = observe()
  const swapped = source.replace(' with { changes: @sandbox }', '')
    .replace('42 as normal', '42 with { changes: @sandbox } as normal')
  const work = []
  for (const [id, file, operation, trial, normal] of [
    ['a', source, reviews, 'sandbox', null],
    ['b', swapped, reviews, null, 'sandbox'],
    ['c', swapped, pushes, null, 'sandbox'],
    ['d', source, reviews, 'sandbox', null],
  ]) {
    const uses = expected(operation, trial, normal)
    const plan = inspect(file, room(operation, both))
    assert.equal(matches('uses', uses)(plan), 'pass')
    const { record, project, host } = log.job(id)
    plan.run(project, host)
    work.push(...receipts(id, uses))
    const sent = matches('sent', calls(uses))
    const arrived = matches('entries', work)
    const correct = together(sent, arrived)
    const live = { sent: record.sent, entries: log.entries }
    assert.equal(correct(live), 'pass')
    const replay = JSON.parse(JSON.stringify(live))
    assert.equal(correct(replay), 'pass')
    if (id === 'a') t.diagnostic(JSON.stringify(live))

    // Same counts and claims, wrong listeners. Then break just the send record, then both.
    const wrong = structuredClone(replay)
    const [a, b] = wrong.entries.slice(-2)
    ;[a.listener, b.listener] = [b.listener, a.listener]
    assert.equal(correct(wrong), 'fail')
    assert.equal(together(sent)(wrong), 'pass')
    assert.equal(correct({ sent: replay.sent }), 'unknown')
    assert.equal(correct({ entries: wrong.entries }), 'fail')
    const badSend = { ...replay, sent: [replay.sent[0], replay.sent[0]] }
    assert.equal(correct(badSend), 'fail')
    assert.equal(together(arrived)(badSend), 'pass')
    assert.equal(correct({ ...badSend, entries: wrong.entries }), 'fail')
  }
})

test('a bad choice never starts the good sibling or falls back to the project', t => {
  const log = observe()
  const idle = { opened: [], started: [], sent: [] }
  for (const local of [true, false]) {
    const { record, project, host } = log.job('rejected', local ? both : [pushes])
    const refused = error => {
      assert.equal(Object.getPrototypeOf(error), Error.prototype)
      assert.match(error.message, /watch_reviews/)
      assert.ok(error.message.includes(local ? 'trial > w' : 'normal > w'))
      if (local) assert.match(error.message, /sandbox/)
      t.diagnostic(error.message)
      return true
    }
    if (local) assert.throws(() => inspect(source, room(reviews, [pushes])), refused)
    else assert.throws(() => inspect(source, room(reviews, both)).run(project, host), refused)
    assert.deepEqual(record, idle)
    assert.deepEqual(log.entries, [])
  }
  const normal = source.split('\n').filter(line => !line.endsWith('as trial')).join('\n')
  const { project, host } = log.job('normal')
  inspect(normal, room(reviews, [pushes])).run(project, host)
  assert.deepEqual(log.entries, receipts('normal', expected(reviews, null, null).slice(1)))
})
