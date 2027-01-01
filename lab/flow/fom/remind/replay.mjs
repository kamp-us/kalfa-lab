import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { record } from './subject.mjs'

const source = readFileSync(process.argv[2] ?? 'remind.fab', 'utf8')
const start = process.argv[3] ?? 'remind with { book: @mine } as today'
const path = './exports/a.wav'
const scan = (change, cut) => ({op:'scan', path, change, cut})
const steps = [scan('A', 'mapped'), {op:'archive', book:'mine', id:7}, {op:'restart'},
  scan('B', 'answered'), {op:'add', book:'mine', text:path + ': later'}, {op:'inspect'},
  {op:'restart'}, scan('C'), {op:'restart'}]
const books = {mine: [path + ': first', './exports/b.wav: other', path + ': second'], can:[path + ': Can']}
const { snapshots, raw } = await record({source, start, books, steps})
if (process.env.RAW) console.log(JSON.stringify({source, start, steps, books, snapshots, raw}))
else {
  console.log(source, start)
  for (const [index, state] of snapshots.entries()) console.log(JSON.stringify({step:steps[index], state}))
}
if (!process.argv[2] && !process.argv[3]) {
  const all = kind => raw.trace.filter(row => row.kind === kind).map(row => row.value)
  const sends = all('send')
  const calls = raw.brief.filter(row => row.msg?._tag === 'call').map(row => row.msg)
  assert.equal(sends.length, 3)
  assert.equal(new Set(sends.map(req => req.id)).size, 3)
  assert.deepEqual(all('waiting').map(row => row.value.request), sends)
  assert.deepEqual(all('lookup'), [sends[1]])
  assert.deepEqual(calls, sends.map(({id, input, target}) => ({_tag:'call', id, input, operation:target[1]})))
  for (const req of sends) assert.equal(req.notebook, raw.brief[0].state.notebook)
  assert.notEqual(raw.mine[0].state.notebook, raw.can[0].state.notebook)
  assert.deepEqual(raw.trace.slice(0,2).map(item => item.kind), ['prepared','prepared'])
  for (const {name, notebook, events} of all('prepared')) {
    assert.equal(notebook, raw[name][0].state.notebook)
    assert.deepEqual(events.map(event => event.data.text), books[name])
  }
  assert.equal(all('open').length, 4)
  for (const opened of all('open')) assert.equal(opened.notebook, raw.mine[0].state.notebook)
  assert.equal(snapshots[3].reports.length, 2)
  assert.equal(snapshots[3].public.length, 1)
  assert.equal(snapshots[3].replies.length, 1)
  assert.deepEqual(snapshots.map(row => row.exit), [71,null,null,72,null,null,null,null,null])
  assert.deepEqual(snapshots.at(-1).public.map(event => event.ids), [[9],[9],[9,10]])
  assert.deepEqual(raw.listener.filter(row => row.msg?._tag === 'call').map(row => row.msg.input), snapshots.at(-1).public)

  // Same file and starts, change only the two string reads. A host that
  // constructs a fixed request instead of executing the map fails here.
  const swapped = source.replace('path: .path, change: .change', 'path: .change, change: .path')
  const probe = await record({source:swapped, start, books:{...books, mine:['A: yes', path + ': no']}, steps:[scan('A')]})
  assert.deepEqual(probe.snapshots[0].public, [{path:'A',change:path,ids:[7]}])
}
