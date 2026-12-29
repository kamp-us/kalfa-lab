import test from 'node:test'
import assert from 'node:assert/strict'
import { reconstruct } from './history.ts'

const first = { id: '007', operation: 'Save', input: { text: 'milk' } }
const second = { ...first, id: '7' }
const milk = id => ({ id, text: 'milk' })
const saved = id => [{ name: 'saved', data: milk(id) }]
const facts = rows => ({ notebook: 'a', rows })
const unknown = { kind: 'unknown' }

// Only the call rows determine display order. No other order agrees with it.
const rows = [
  { kind: 'applied', source: 'b2' },
  { kind: 'answer', message: 'b2', delivery: 2, call: second, reply: milk(3), events: saved(3) },
  { kind: 'call', message: 'a1', call: first },
  { kind: 'issued', source: 'a2', delivery: 2, call: second },
  { kind: 'call', message: 'a2', call: second },
  { kind: 'applied', source: 'b1' },
  { kind: 'issued', source: 'a1', delivery: 91, call: first },
  { kind: 'answer', message: 'b1', delivery: 91, call: first, reply: milk(42), events: saved(42) },
]
const calls = [
  { ...first, reply: milk(42), events: saved(42) },
  { ...second, reply: milk(3), events: saved(3) },
]

function check(read, expected, label) {
  // As in a persisted read, repeated values are independent objects.
  const input = read === undefined ? undefined : JSON.parse(JSON.stringify(read))
  const before = structuredClone(input)
  assert.deepEqual(reconstruct('a', input), expected, label)
  assert.deepEqual(input, before, `read mutated: ${label}`)
}

test('only a matching, present read can establish an empty history', () => {
  check(facts([]), { kind: 'found', calls: [] }, 'empty')
  for (const read of [undefined, null, false, [], {}, { notebook: 'a' }, { rows: [] },
    facts(null), facts({}), { notebook: 'A', rows: [] }, { notebook: 'b', rows }]) {
    check(read, unknown, JSON.stringify(read))
  }
})

test('joins opaque requests in call order, including answers before calls', () => {
  check(facts(rows), { kind: 'found', calls }, 'scrambled')
  check(facts([...rows].reverse()), { kind: 'found', calls: [...calls].reverse() }, 'reversed')
})

test('reports a reply swap verbatim, leaving recorded events alone', () => {
  const swapped = rows.map(row => row.kind !== 'answer' ? row :
    { ...row, reply: row.message === 'b1' ? milk(3) : milk(42) })
  check(facts(swapped), { kind: 'found', calls: [
    { ...calls[0], reply: milk(3) }, { ...calls[1], reply: milk(42) },
  ] }, 'swapped')
})

test('unrelated operation: compares nested JSON by value and projects only public fields', () => {
  const call = { id: '__proto__', operation: 'Mix', input: [{ x: false, y: { a: 1, b: null } }, 0] }
  const reordered = { ...call, input: [{ y: { b: null, a: 1 }, x: false }, 0] }
  const events = [{ name: 'z', data: null }, { name: 'a', data: [false, { extra: 1 }] }]
  const delivery = Number.MAX_SAFE_INTEGER
  const group = [
    { kind: 'issued', source: '7', delivery, call: reordered },
    { kind: 'answer', message: '007', delivery, call, reply: false,
      events: events.map(event => ({ ...event, extra: 1 })), extra: 1 },
    { kind: 'applied', source: '007' },
    { kind: 'call', message: '7', call: { ...call, extra: 1 } },
  ]
  check(facts(group), { kind: 'found', calls: [{ ...call, reply: false, events }] }, 'Mix')
  group[0].call.input[0].y.a = '1'
  check(facts(group), unknown, 'nested type mismatch')
  group[0].call.input = [...call.input].reverse()
  check(facts(group), unknown, 'array order mismatch')
})

test('null input and reply and no events are complete evidence', () => {
  const call = { id: '7', operation: 'Reset', input: null }
  check(facts([
    { kind: 'call', message: 'x', call },
    { kind: 'issued', source: 'x', delivery: 1, call },
    { kind: 'answer', message: 'y', delivery: 1, call, reply: null, events: [] },
    { kind: 'applied', source: 'y' },
  ]), { kind: 'found', calls: [{ ...call, reply: null, events: [] }] }, 'Reset')
})

test('no partial reports: every row is required exactly once', () => {
  for (const row of rows) {
    check(facts(rows.filter(other => other !== row)), unknown, `missing ${row.kind}`)
    check(facts([...rows, row]), unknown, `duplicate ${row.kind}`)
  }
  for (const extra of [null, [], 1, {}, { kind: 'other' }, { kind: 'applied', source: 'orphan' }]) {
    check(facts([...rows, extra]), unknown, `extra ${JSON.stringify(extra)}`)
  }
})

test('rejects ambiguous identities even when matching references change together', () => {
  for (const [label, change] of [
    ['request', row => row.call ? { call: first } : {}],
    ['delivery', row => row.delivery ? { delivery: 2 } : {}],
    ['call message', row => row.message === 'a1' ? { message: 'a2' } : row.source === 'a1' ? { source: 'a2' } : {}],
    ['answer message', row => row.message === 'b1' ? { message: 'b2' } : row.source === 'b1' ? { source: 'b2' } : {}],
    ['cross-kind message', row => row.message === 'b1' ? { message: 'a2' } : row.source === 'b1' ? { source: 'a2' } : {}],
  ]) {
    check(facts(rows.map(row => ({ ...row, ...change(row) }))), unknown, label)
  }
})

test('links cannot be inferred from matching request IDs alone', () => {
  for (const [kind, field, left, right] of [
    ['issued', 'source', 'a1', 'a2'], ['answer', 'delivery', 91, 2],
  ]) {
    const crossed = rows.map(row => row.kind === kind ? { ...row, [field]: row[field] === left ? right : left } : row)
    check(facts(crossed), unknown, `crossed ${field}`)
  }
  for (const row of rows) {
    const changes = row.call ? [
      { call: { ...row.call, id: 'other' } }, { call: { ...row.call, operation: 'Other' } },
      { call: { ...row.call, input: { text: 'water' } } },
    ] : []
    if ('source' in row) changes.push({ source: 'missing' }, { source: row.kind === 'issued' ? 'b1' : 'a1' })
    if ('delivery' in row) changes.push({ delivery: 17 })
    for (const change of changes) {
      check(facts(rows.map(other => other === row ? { ...row, ...change } : other)), unknown,
        `${row.kind}: ${JSON.stringify(change)}`)
    }
  }
})

test('rejects malformed values even when all occurrences agree', () => {
  for (const delivery of [0, -1, 1.5, 2 ** 53, '91', null, undefined]) {
    check(facts(rows.map(row => row.delivery === 91 ? { ...row, delivery } : row)), unknown, `delivery ${delivery}`)
  }
  for (const bad of ['', 7, null, undefined]) {
    for (const key of ['id', 'operation']) {
      check(facts(rows.map(row => row.call === first ? { ...row, call: { ...first, [key]: bad } } : row)), unknown, key)
    }
    for (const message of ['a1', 'b1']) {
      check(facts(rows.map(row => row.message === message ? { ...row, message: bad } :
        row.source === message ? { ...row, source: bad } : row)), unknown, `message/source ${message}`)
    }
  }
  for (const call of [null, [], undefined, { id: '007', operation: 'Save' }]) {
    check(facts(rows.map(row => row.call === first ? { ...row, call } : row)), unknown, 'malformed call')
  }
  for (const change of [{ reply: undefined }, ...[undefined, null, {}, [null], [{ name: 'saved' }],
    [{ data: 1 }], [{ name: '', data: 1 }], [...saved(42), { name: 5, data: 1 }]].map(events => ({ events }))]) {
    check(facts(rows.map(row => row.message === 'b1' ? { ...row, ...change } : row)), unknown, 'malformed answer')
  }
})

test('the four row kinds can independently agree or disagree in order', () => {
  // Keep the same interleaving, but independently exchange each pair of rows.
  const bit = { call: 1, issued: 2, answer: 4, applied: 8 }
  for (let mask = 0; mask < 16; mask++) {
    const order = rows.map(row => (mask & bit[row.kind])
      ? rows.find(other => other.kind === row.kind && other !== row) : row)
    const expected = (mask & bit.call) ? [...calls].reverse() : calls
    check(facts(order), { kind: 'found', calls: expected }, `pair swaps ${mask}`)
  }
})

test('a different target can select a mixed history with independent ID namespaces', () => {
  const call = { id: 'b1', operation: 'Count', input: 0 }
  const reply = [{ text: 'not a Note', extra: false }, null]
  const event = { name: 'counted', data: { value: 0, extra: true } }
  const events = [event, event]
  const read = JSON.parse(JSON.stringify({ notebook: '007', rows: [
    { kind: 'issued', source: '7', delivery: 7, call },
    ...rows.slice(0, 3),
    { kind: 'call', message: '7', call },
    ...rows.slice(3),
    { kind: 'answer', message: '007', delivery: 7, call, reply, events },
    { kind: 'applied', source: '007' },
  ] }))
  const before = structuredClone(read)
  assert.deepEqual(reconstruct('7', read), unknown)
  assert.deepEqual(reconstruct('007', read), {
    kind: 'found', calls: [calls[0], { ...call, reply, events }, calls[1]],
  })
  assert.deepEqual(reconstruct('7', read), unknown)
  assert.deepEqual(read, before)
})

test('correct row counts cannot hide a reused link and an unreferenced partner', () => {
  for (const kind of ['call', 'issued', 'answer', 'applied']) {
    const [left, right] = rows.filter(row => row.kind === kind)
    check(facts(rows.map(row => row === right ? left : row)), unknown, `substitute ${kind}`)
  }
  for (const [kind, change] of [
    ['issued', { source: 'a1' }], ['issued', { delivery: 91 }], ['answer', { delivery: 91 }],
  ]) {
    check(facts(rows.map(row => row.kind === kind && row.call === second ? { ...row, ...change } : row)),
      unknown, `${kind} reuses ${JSON.stringify(change)}`)
  }
})

test('user JSON keys are significant on either side of each call comparison', () => {
  for (const kind of ['call', 'issued', 'answer']) {
    for (const input of [{}, { text: 'milk', extra: null }, ['milk'], { text: ['milk'] }]) {
      const changed = rows.map(row => row.kind === kind && row.call === first
        ? { ...row, call: { ...first, input } } : row)
      check(facts(changed), unknown, `${kind} input ${JSON.stringify(input)}`)
    }
  }
})

test('request identity is unique even across different operations and inputs', () => {
  const reused = { id: first.id, operation: 'Count', input: 0 }
  check(facts(rows.map(row => row.call === second ? { ...row, call: reused } : row)), unknown, 'same ID')
})

test('a Save with missing or incorrect saved events is still inspectable', () => {
  for (const events of [[], saved(3), [...saved(42), ...saved(42)]]) {
    const changed = rows.map(row => row.message === 'b1' ? { ...row, events } : row)
    check(facts(changed), { kind: 'found', calls: [{ ...calls[0], events }, calls[1]] }, JSON.stringify(events))
  }
})
