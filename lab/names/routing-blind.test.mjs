import test from 'node:test'
import assert from 'node:assert/strict'
import {run} from './subject.mjs'

const bind = (flow, book, name = 'notes') => ['bind', flow, name, book]
const project = (actor, id, name = 'notes', text = id) => ['prepare', actor, 'project', name, id, text]
const personal = (actor, id, name = 'notes', text = id) => ['prepare', actor, 'personal', name, id, text]
const send = id => ['send', id]
const reopen = ['reopen']

function scenario(title, actions) {
  test(title, async () => {
    const snapshots = await run(actions)
    assert.equal(snapshots.length, actions.length)
    const {flows, books} = snapshots[0]
    const prepared = {project: [], a1: [], a2: [], n1: []}
    const received = {A: [], B: [], C: [], D: []}
    const addresses = [...Object.keys(prepared).map(k => flows[k]), ...Object.keys(received).map(k => books[k])]
    assert.ok(addresses.every(a => typeof a === 'string' && a.length > 0))
    assert.equal(new Set(addresses).size, addresses.length)
    const represented = {ada: 'a1', noor: 'n1'}
    const bindings = new Map(), requests = new Map()
    for (const [i, action] of actions.entries()) {
      const [op, first, second, third, id, text] = action
      let result = null
      if (op === 'bind') bindings.set(`${first}:${second}`, third)
      if (op === 'represent') represented.ada = first
      if (op === 'prepare') {
        const flow = second === 'project' ? 'project' : represented[first]
        const book = bindings.get(`${flow}:${third}`)
        const request = {id, actor: first, name: third, text, notebook: book ? books[book] : null}
        prepared[flow].push(request)
        requests.set(id, {book, text})
        result = book ? request : 'unbound'
      }
      if (op === 'send') {
        const held = requests.get(first)
        result = 'unbound'
        if (held.book) {
          const journal = received[held.book]
          result = {id: 7 + journal.length, text: held.text}
          journal.push({id: first, text: held.text})
          requests.delete(first)
        }
      }
      assert.deepEqual(snapshots[i], {result, flows, books, prepared, received}, `step ${i}: ${action}`)
    }
  })
}

for (const [flow, actor, name, decoy, peer] of [
  ['project', 'ada', 'notes', 'a1', 'ada'],
  ['project', 'scout', 'other', 'n1', 'noor'],
  ['a1', 'ada', 'other', 'project', 'scout'],
  ['n1', 'noor', 'notes', 'project', 'ada'],
]) {
  const target = flow === 'project' ? project : personal
  const outside = flow === 'project' ? personal : project
  const other = name === 'notes' ? 'other' : 'notes'
  scenario(`${flow}/${name}: no fallback or later release with live work`, [
    bind(decoy, 'B', name), outside(peer, 'pending', name),
    bind(flow, 'A', other), target(actor, 'warm', other), send('warm'),
    target(actor, 'early', name), send('early'), target(actor, 'late', name), target(actor, 'cold', name),
    bind(flow, 'C', name), send('late'), send('early'), target(actor, 'good', name), send('good'),
    send('late'), reopen, send('cold'), send('early'), send('pending'), send('late'),
  ])
  scenario(`${flow}/${name}: old success cannot undo a move`, [
    bind(flow, 'A', name), target(actor, 'old', name), target(actor, 'older', name),
    bind(flow, 'B', name), target(actor, 'middle', name), send('old'), target(actor, 'next', name),
    send('next'), bind(flow, 'C', name), reopen, send('older'), target(actor, 'new', name),
    send('middle'), target(actor, 'last', name), send('last'), send('new'),
  ])
}

scenario('Ada and Scout share project; equal replies across names cannot hide swaps', [
  bind('project', 'A'), bind('project', 'B', 'other'), project('ada', 'one', 'notes', 'same'),
  project('scout', 'two', 'other', 'same'), project('scout', 'three'), project('ada', 'four', 'other'),
  reopen, send('two'), send('one'), send('four'), send('three'),
])
scenario('changing representation never moves held work or changes Noor or project', [
  bind('a1', 'A'), bind('a2', 'B'), bind('n1', 'C'), bind('project', 'D'),
  personal('ada', 'first'), ['represent', 'a2'], personal('ada', 'second'), personal('noor', 'third'),
  project('ada', 'shared'), send('first'), personal('ada', 'again'), ['represent', 'a1'],
  send('second'), personal('ada', 'back'), send('back'), send('third'), send('shared'), send('again'),
])
scenario('unbound in new representation despite personal and project success', [
  personal('ada', 'initial'), send('initial'), bind('project', 'B'), project('ada', 'busy'),
  personal('ada', 'alone'), send('alone'), reopen, bind('a1', 'A'), send('initial'), send('alone'),
  personal('ada', 'home'), send('home'),
  ['represent', 'a2'], personal('ada', 'missing'), send('missing'), bind('a2', 'C'), send('missing'),
  personal('ada', 'fixed'), send('fixed'), ['represent', 'a1'], send('missing'), reopen, send('missing'), send('busy'),
])
scenario('Ada and Noor: independent personal bindings, shared project and destination', [
  bind('a1', 'A'), bind('n1', 'B'), bind('project', 'A'), personal('ada', 'ada-note'),
  personal('noor', 'noor-note'), project('noor', 'shared'), project('ada', 'also-shared'),
  bind('n1', 'A'), reopen, send('also-shared'), send('noor-note'), personal('noor', 'latest'),
  send('latest'), send('shared'), send('ada-note'),
])
