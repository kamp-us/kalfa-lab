import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { recover } from './recover.ts'

const use = mode => ({ notebook: 'n', request: '7', mode, input: { revision: 'r1', body: 'fix' } })
const patch = text => ({ kind: 'patch', patch: text })
const refused = { kind: 'refused', reason: 'needs review' }
const unknown = { kind: 'unknown' }
const conflict = { kind: 'conflict' }
const fresh = ['beforeClaim', 'claimed', 'beforeWork', 'provider', 'afterWork', 'saved']
const pending = fresh.slice(2)

function scenario(t) {
  const directory = mkdtempSync(join(tmpdir(), 'repair-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const jobs = new Map()
  let cost = 0

  function run(request, reply, expected = fresh, stop) {
    const trace = []
    const exit = new Error('interrupted')
    function visit(name) {
      trace.push(name)
      if (name === stop) throw exit
    }
    function provider(input, key) {
      assert.deepEqual(input, request.input)
      if (request.mode === 'keyed') {
        assert.equal(typeof key, 'string')
        assert.ok(key.length > 0)
        if (!jobs.has(key)) {
          jobs.set(key, structuredClone(reply))
          cost += 20
        }
      } else {
        assert.equal(key, undefined)
        if (request.mode === 'manual') cost += 20
      }
      visit('provider') // A throw here loses the reply after any charge.
      return key === undefined ? reply : structuredClone(jobs.get(key))
    }
    const execute = () => recover(directory, request, provider, visit)
    if (stop) {
      assert.throws(execute, error => error === exit)
      assert.deepEqual(trace, expected.slice(0, expected.indexOf(stop) + 1))
    } else {
      const result = execute()
      assert.deepEqual(trace, expected)
      return result
    }
  }
  return { run, cost: () => cost }
}

test('manual cuts leave no claim, lasting uncertainty, or a saved refusal', t => {
  for (const stop of ['beforeClaim', 'claimed', 'beforeWork', 'afterWork', 'saved']) {
    const { run, cost } = scenario(t)
    const request = use('manual')
    run(request, refused, fresh, stop)
    if (stop === 'beforeClaim') request.input.body = 'different'
    const expected = stop === 'beforeClaim' ? patch('new') : stop === 'saved' ? refused : unknown
    assert.deepEqual(run(request, patch('new'), stop === 'beforeClaim' ? fresh : []), expected)
    assert.deepEqual(run(request, patch('later'), []), expected)
    assert.equal(cost(), ['claimed', 'beforeWork'].includes(stop) ? 0 : 20)
  }
})

test('repeatable work reads again until an answer is saved', t => {
  for (const stop of ['claimed', 'beforeWork', 'afterWork', 'saved']) {
    const { run, cost } = scenario(t)
    run(use('repeatable'), patch('old'), fresh, stop)
    const expected = stop === 'saved' ? patch('old') : refused
    assert.deepEqual(run(use('repeatable'), refused, stop === 'saved' ? [] : pending), expected)
    assert.deepEqual(run(use('repeatable'), patch('later'), []), expected)
    assert.equal(cost(), 0)
  }
})

test('keyed retries can stop repeatedly but pay for one job', t => {
  const { run, cost } = scenario(t)
  run(use('keyed'), patch('unused'), fresh, 'claimed')
  run(use('keyed'), patch('unused'), pending, 'beforeWork')
  run(use('keyed'), refused, pending, 'afterWork')
  run(use('keyed'), patch('changed'), pending, 'afterWork')
  run(use('keyed'), patch('changed'), pending, 'saved')
  assert.deepEqual(run(use('keyed'), patch('later'), []), refused)
  assert.equal(cost(), 20)
})

test('provider throws propagate and leave the original claim pending', t => {
  for (const mode of ['repeatable', 'keyed', 'manual']) {
    const { run, cost } = scenario(t)
    run(use(mode), patch('first'), fresh, 'provider')
    const expected = { repeatable: patch('second'), keyed: patch('first'), manual: unknown }[mode]
    assert.deepEqual(run(use(mode), patch('second'), mode === 'manual' ? [] : pending), expected)
    assert.deepEqual(run(use(mode), refused, []), expected)
    assert.equal(cost(), mode === 'repeatable' ? 0 : 20)
  }
})

test('interleaved notebook and request pairs own different jobs for identical input', t => {
  const { run, cost } = scenario(t)
  const requests = [['n', '7'], ['n', '007'], ['n/n', '7'], ['n', 'n/7']]
    .map(([notebook, request]) => ({ ...use('keyed'), notebook, request }))
  for (const [i, request] of requests.entries()) {
    run(request, patch(String(i)), fresh, i === 0 ? 'afterWork' : 'saved')
  }
  for (const [i, request] of requests.entries()) {
    assert.deepEqual(run(request, refused, i === 0 ? pending : []), patch(String(i)))
  }
  assert.equal(cost(), 80)
})

test('pending and saved claims reject changed fields but not reordered or copied objects', t => {
  function checkConflicts(run, request) {
    request.input.body = 'other'
    assert.deepEqual(run(request, refused, []), conflict)
    assert.deepEqual(run(use('keyed'), refused, []), conflict)
    assert.deepEqual(run({ ...request, input: { body: 'fix', revision: 'r2' } }, refused, []), conflict)
  }
  const reordered = { ...use('manual'), input: { body: 'fix', revision: 'r1' } }
  const open = scenario(t)
  const original = use('manual')
  open.run(original, refused, fresh, 'claimed')
  checkConflicts(open.run, original)
  assert.deepEqual(open.run(reordered, refused, []), unknown)
  assert.equal(open.cost(), 0)

  const saved = scenario(t)
  const request = use('manual')
  const reply = patch('original')
  const answer = saved.run(request, reply)
  assert.deepEqual(answer, patch('original'))
  Reflect.set(answer, 'patch', 'edited')
  reply.patch = 'changed'
  checkConflicts(saved.run, request)
  assert.deepEqual(saved.run(reordered, refused, []), patch('original'))
  assert.equal(saved.cost(), 20)
})
