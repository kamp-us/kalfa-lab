import test from 'node:test'
import assert from 'node:assert/strict'
import { inspect } from './study.ts'

function ordinaryError(action, ...details) {
  assert.throws(action, error => {
    assert.ok(error instanceof Error)
    assert.equal(Object.getPrototypeOf(error), Error.prototype)
    for (const detail of details) assert.ok(error.message.includes(detail), error.message)
    return true
  })
}

function bag(events) {
  return events.toSorted((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
}

function row(path, request, role, operation, provider = null) {
  return { path: path.split(' '), request, role, operation, provider }
}

function compile(source, room, expected) {
  let job
  assert.doesNotThrow(() => { job = inspect(source, room) })
  const use = ({ path, role, operation, provider }) => [path, role, operation, provider]
  assert.deepEqual(bag(job.uses.map(use)), bag(expected.map(use)))
  return job
}

function record(services = {}) {
  const events = []
  const receive = (kind, name) => ({ path, role, operation, request }) => {
    events.push([kind, name, [...path], role, operation, request])
  }
  const project = new Map(Object.entries(services).map(([role, offers]) =>
    [role, { offers, receive: receive('project', role) }]))
  const host = {
    start(path) { events.push(['start', [...path]]) },
    open(alias) {
      events.push(['open', alias])
      return receive('local', alias)
    },
    send(provider, call) { receive('send', provider)(call) },
  }
  return { events, project, host }
}

function exercise(job, trace, rows, aliases, service = trace) {
  assert.doesNotThrow(() => job.run(service.project, trace.host))
  const expected = aliases.flatMap(alias => [['start', [alias]], ['open', alias]])
  const starts = new Set()
  for (const { path, role, operation, request, provider } of rows) {
    for (let i = 1; i <= path.length; i++) starts.add(path.slice(0, i).join(' '))
    const fields = [path, role, operation, request]
    expected.push(['send', provider, ...fields])
    expected.push(provider === null ? ['project', role, ...fields] : ['local', provider, ...fields])
  }
  for (const path of starts) expected.push(['start', path.split(' ')])
  const actual = trace.events.splice(0)
  if (service !== trace) actual.push(...service.events.splice(0))
  assert.deepEqual(bag(actual), bag(expected))
}

const review = { role: 'changes', operation: 'watch_reviews' }
const push = { role: 'changes', operation: 'watch_pushes' }
const both = ['watch_reviews', 'watch_pushes']
const bundle = `from . use pair, peek
args --request
pair --request $request as inner
peek --request $request as end`
const pair = `from . use scan, peek
args --request
scan --request $request as main
peek --request $request as end`

function fanoutRoom(offers = both) {
  return new Map([
    ['bundle', bundle], ['pair', pair], ['peek', { needs: [review] }],
    ['scan', { needs: [review, push, { role: 'log', operation: 'append' }] }],
    ['desk', { offers: both }], ['probe', { offers }], ['ledger', { offers: ['append'] }],
  ])
}

test('changing only one target routes the full subtree, not its siblings or other roles', () => {
  for (const target of ['changes', 'other']) {
    const source = `from . use desk, ledger, bundle
desk as changes
desk as other
ledger as book
bundle --request 17 with { changes: @${target} } as selected
bundle --request 37 as plain
bundle --request 71 with { log: @book, changes: @other } as fixed`
    const rows = []
    for (const [name, request, changes, log] of [
      ['selected', 17, target, null], ['plain', 37, null, null], ['fixed', 71, 'other', 'book'],
    ]) {
      rows.push(
        row(`${name} inner main`, request, 'changes', 'watch_reviews', changes),
        row(`${name} inner main`, request, 'changes', 'watch_pushes', changes),
        row(`${name} inner main`, request, 'log', 'append', log),
        row(`${name} inner end`, request, 'changes', 'watch_reviews', changes),
        row(`${name} end`, request, 'changes', 'watch_reviews', changes),
      )
    }
    const job = compile(source, fanoutRoom(), rows)
    exercise(job, record({ changes: both, log: ['append'] }), rows, ['changes', 'other', 'book'])
  }
})

test('identical source, aliases and shared project survive interleaved jobs and fresh opens', () => {
  const source = `from . use desk, relay
desk as changes
relay --request 23 with { changes: @changes } as near
relay --request 24 as far`
  const jobs = [review, push].map(need => {
    const room = new Map([
      ['desk', { offers: [need.operation] }], ['sensor', { needs: [need] }],
      ['relay', 'from . use sensor\nargs --request\nsensor --request $request as check'],
    ])
    const rows = [row('near check', 23, 'changes', need.operation, 'changes'),
      row('far check', 24, 'changes', need.operation)]
    return { job: compile(source, room, rows), rows }
  })
  const shared = record({ changes: both })
  const hosts = []
  for (const { job, rows } of [jobs[0], jobs[1], jobs[0]]) {
    const trace = record()
    exercise(job, trace, rows, ['changes'], shared)
    hosts.push(trace)
    for (const previous of hosts) assert.deepEqual(previous.events, [])
  }
})

test('direct native starts preserve distinct role pairs, decimal bounds and idle listeners', () => {
  const room = new Map([
    ['sink', { offers: ['deliver'] }],
    ['emit', { needs: [{ role: 'constructor', operation: 'deliver' }, { role: 'mail', operation: 'deliver' }] }],
  ])
  const rows = ['constructor', 'mail'].flatMap(role => [
    row('first', 1, role, 'deliver', 'sink_one'),
    row('last', Number.MAX_SAFE_INTEGER, role, 'deliver', 'sink_one'),
  ])
  const local = compile(`from . use sink, emit
sink as idle
sink as sink_one
emit --request 1 with { constructor: @sink_one, mail: @sink_one } as first
emit --request 9007199254740991 with { constructor: @sink_one, mail: @sink_one } as last`, room, rows)
  exercise(local, record(), rows, ['idle', 'sink_one'])
  const direct = ['constructor', 'mail'].map(role => row('alone', 9, role, 'deliver'))
  const open = compile('from . use emit\nemit --request 9 as alone', room, direct)
  exercise(open, record({ constructor: ['deliver'], mail: ['deliver'] }), direct, [])
})

test('project preflight checks the last nested need anew before any callback', () => {
  const rows = [row('early', 3, 'changes', 'watch_reviews', 'changes'),
    row('middle', 4, 'log', 'append'), row('late deep leaf', 5, 'changes', 'watch_pushes')]
  const job = compile(`from . use desk, peek, write, outer
desk as changes
peek --request 3 with { changes: @changes } as early
write --request 4 as middle
outer --request 5 as late`, new Map([
    ['desk', { offers: both }], ['peek', { needs: [review] }],
    ['write', { needs: [{ role: 'log', operation: 'append' }] }], ['check', { needs: [push] }],
    ['outer', 'from . use relay\nargs --request\nrelay --request $request as deep'],
    ['relay', 'from . use check\nargs --request\ncheck --request $request as leaf'],
  ]), rows)
  const good = record({ changes: ['watch_pushes'], log: ['append'] })
  exercise(job, good, rows, ['changes'])
  for (const services of [{ log: ['append'] }, { log: ['append'], changes: ['watch_reviews'] }]) {
    const bad = record(services)
    ordinaryError(() => job.run(bad.project, bad.host), 'changes', 'watch_pushes', 'late > deep > leaf')
    assert.deepEqual(bad.events, [])
    assert.deepEqual(good.events, [])
  }
  exercise(job, record({ changes: both, log: ['append'] }), rows, ['changes'])
  assert.deepEqual(good.events, [])
})

test('incompatible explicit listener cannot borrow another listener’s offers', () => {
  for (const [offered, missing] of [['watch_reviews', 'watch_pushes'], ['watch_pushes', 'watch_reviews']]) {
    const room = fanoutRoom([offered])
    // Only one failing path, even when the listener lacks watch_reviews.
    room.set('peek', { needs: [{ role: 'log', operation: 'append' }] })
    ordinaryError(() => inspect(`from . use desk, probe, bundle
desk as changes
probe as sandbox
bundle --request 6 with { changes: @changes } as before
bundle --request 7 with { changes: @sandbox } as after`, room),
    'sandbox', 'changes', missing, 'after > inner > main')
  }
})

function reject(source, room = fanoutRoom()) {
  ordinaryError(() => inspect(source, room))
}

test('bindings require unique used roles and earlier local listeners', () => {
  const header = 'from . use desk, peek\ndesk as one\n'
  for (const fields of ['changes: @one, changes: @two', 'changes: @one, log: @two',
    'changes: @absent', 'changes: one']) {
    reject(`${header}desk as two\npeek --request 8 with { ${fields} } as attempt`)
  }
  reject(`${header}peek --request 8 with { changes: @two } as attempt\ndesk as two`)
  reject(`${header}peek --request 7 as two\npeek --request 8 with { changes: @two } as attempt`)
})

test('imports, explicit names and wrapper-only forwarding are checked throughout the graph', () => {
  for (const source of [
    'from . use peek, peek\npeek --request 2 as a',
    'from . use desk\ndesk as local\npeek --request 2 as a',
    'from . use absent\nabsent --request 2 as a',
    'from . use peek, desk\ndesk as a\npeek --request 2 as a',
    'from . use peek\npeek --request 2 as a\npeek --request 3 as a',
    'from . use peek\npeek --request 2',
    'from . use desk\ndesk as local',
  ]) reject(source)
  for (const body of [
    'from . use bundle\nargs --request\nbundle --request $request as loop',
    'from . use peek, desk\nargs --request\ndesk as local\npeek --request $request as end',
    'from . use peek\nargs --request\npeek --request 2 as end',
    'from . use peek\npeek --request $request as end',
    'from . use peek\nargs --request\npeek --request $request as end\npeek --request $request as end',
    'from . use peek\nargs --request',
  ]) reject('from . use bundle\nbundle --request 2 as a', fanoutRoom().set('pair', body))
})

test('a root request is exactly one canonical positive safe decimal', () => {
  for (const args of ['', '--request 0', '--request 01', '--request -1', '--request 9007199254740992',
    '--request $request', '--request 2 --request 3', '--request 3 --extra 7']) {
    reject(`from . use peek\npeek ${args} as a`)
  }
})
