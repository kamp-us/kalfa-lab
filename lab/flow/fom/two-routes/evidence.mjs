import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { record } from './subject.mjs'

const source = readFileSync(process.argv[2] ?? 'remind.fab', 'utf8')
const start = 'remind with { book: @mine } as today'
const directory = /watch --path "([^"]+)"/.exec(source)[1]
const audit = /audit as (\w+)/.exec(source)[1]
const report = /brief as (\w+)/.exec(source)[1]
const mix = directory + '/mix.wav', other = directory + '/other.wav'
const notes = [mix + ': before', other + ': private']
const first = {path:mix, change:'a'}, second = {path:other, change:'z'}, third = {path:mix, change:'A'}
const restart = {op:'restart'}
const steps = [
  {op:'scan', ...first}, {op:'offline'}, {op:'scan', ...second, cut:'done'}, restart,
  {op:'scan', ...third, cut:'answered'}, restart, restart, {op:'archive', id:7},
  {op:'add', text:mix + ': after'}, {op:'online'}, restart,
]
const {snapshots, raw} = await record({source, start, notes, steps})
const last = snapshots.at(-1)
const all = kind => raw.trace.filter(r => r.kind === kind).map(r => r.value)
const sends = all('send')
const audits = sends.filter(r => r.target[0] === audit)
const reviews = sends.filter(r => r.target[0] === report)
const scans = [first, second, third]
const prepared = {name:'mine', notebook:raw.mine[0].state.notebook}
assert.deepEqual(all('prepared').map(({name,notebook}) => ({name,notebook})),
  [prepared, {name:'can', notebook:raw.can[0].state.notebook}])
assert.deepEqual(all('prepared')[0].events.map(event => event.data.text), notes)
assert.deepEqual(all('open'), [prepared, prepared, prepared])
assert.deepEqual(all('output'), last.inputs.map(({notes}) => ({...prepared, notes})))
assert.deepEqual(all('mapped'), last.inputs)
assert.deepEqual(last.reads, last.inputs.map(({change, notes}) => ({change, notes})))
assert.equal(all('attach').length, 5)
assert.equal(new Set(all('attach').map(a => a.pid)).size, 5)
for (const attach of all('attach')) {
  assert.equal(attach.audit, raw.audit[0].state.notebook)
  assert.equal(attach.brief, raw.brief[0].state.notebook)
}
assert.notEqual(raw.audit[0].state.notebook, raw.brief[0].state.notebook)
assert.equal(new Set(sends.map(req => req.id)).size, 6)
assert.deepEqual(all('waiting').map(entry => entry.value.request), sends)
assert.deepEqual(all('lookup'), [audits[2]])
const requests = raw.trace.filter(r => ['send','lookup'].includes(r.kind))
assert.deepEqual(all('invoked'), requests.map(({kind, value:{target, notebook, id, input}}) => ({
  method:kind === 'send' ? 'client' : 'recover', operation:target[1], notebook, id, input,
})), 'actual Program API')

// Read the caller files at each exit, before launching a replacement process.
assert.deepEqual(raw.cuts.map(c => c.index), [2,4])
const key = event => JSON.stringify([event.change, audit])
const done = new Map(raw.cuts[0].checkpoints), answered = new Map(raw.cuts[1].checkpoints)
assert.deepEqual(done.get(key(second)), {kind:'done'})
assert.deepEqual(answered.get(key(second)), {kind:'done'})
assert.equal(answered.get(key(third)).kind, 'waiting')
assert.deepEqual(answered.get(key(third)).request, audits[2])
assert.deepEqual(raw.cuts.map(c => c.queue.map(o => o.data)), [[second], [second,third]])
assert.deepEqual(snapshots.map(s => s.exit), [null,null,73,null,74,null,null,null,null,null,null])
assert.deepEqual(snapshots[2].audit, [first,second])
assert.deepEqual(snapshots[3], {...snapshots[2], exit:null})
assert.deepEqual(snapshots[4].audit, scans)
assert.deepEqual(snapshots[4].auditLookups, [])
assert.deepEqual(snapshots[5], {...snapshots[4], exit:null, auditLookups:[third]})
assert.deepEqual(snapshots[6], snapshots[5])
assert.deepEqual(last, snapshots[9])
assert.deepEqual(last.auditSends, scans)
assert.deepEqual(last.auditLookups, [third])
assert.deepEqual(all('record'), scans)
assert.deepEqual(all('receipt'), [true,true,true])
assert.deepEqual(last.public, [first, second, third].map((event,i) => ({...event, ids:[7+i]})))

function committed(rows) {
  const applied = new Set(rows.filter(r => r._tag === 'applied').map(r => r.sourceId))
  return rows.filter(r => r.msg?._tag === 'step_ok' && applied.has(r.id)).map(r => r.msg)
}
function recipient(rows, requests, operation, inputs) {
  const calls = rows.filter(r => r.msg?._tag === 'call').map(r => r.msg)
  assert.deepEqual(calls, requests.map(({id,input}) => ({_tag:'call', id, operation, input})))
  for (const request of requests) assert.equal(request.notebook, rows[0].state.notebook)
  const commits = committed(rows)
  assert.deepEqual(commits.map(r => r.cmd.id), requests.map(r => r.id))
  assert.deepEqual(commits.map(r => r.cmd.input), inputs)
  return commits.map(r => r.value)
}
const logged = recipient(raw.audit, audits, 'record', scans)
assert.deepEqual(logged.map(v => v.writes['["scans"]']), [[first],[first,second],scans], 'durable Audit entries')
const reviewed = recipient(raw.brief, reviews, 'review', last.inputs)
assert.deepEqual(reviewed.map(v => v.reply), last.replies)
assert.deepEqual(reviewed.flatMap(v => v.events), last.public.map(data => ({_tag:'event', name:'reported', data})))
const delivered = committed(raw.listener)
assert.deepEqual(delivered.map(r => r.cmd.input), last.public)
assert.deepEqual(delivered.at(-1).value.writes['["inbox"]'], last.public, 'durable deliveries')
if (process.env.RAW) console.log(JSON.stringify({source, start, notes, steps, snapshots, raw}))
else console.log('disk: two cuts, three Audit commits, one recovery, three Brief reviews and deliveries')
