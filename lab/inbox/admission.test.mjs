import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const lines = text => text.trim().split('\n').map(line => JSON.parse(line))

function history(t) {
  const root = mkdtempSync(join(import.meta.dirname, 'admission-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  function run(phase, batch) {
    const child = spawnSync(process.execPath, ['receiver.mjs', root, 'A', phase], {
      cwd: import.meta.dirname, encoding: 'utf8', timeout: 30000,
      input: JSON.stringify(batch), stdio: [batch ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    })
    if (child.error) throw child.error
    assert.equal(child.status, phase === 'hold' ? 73 : 0, `${phase}: ${child.stderr}\n${child.stdout}`)
    return lines(child.stdout)
  }
  const init = run('init')
  const { recipient } = init[0]
  assert.deepEqual(init, [{ recipient, saved: [] }])
  const request = (id, note) => ({ recipient, sender: 'one', id, input: { note } })
  const dispatches = () => lines(readFileSync(join(root, 'dispatches'), 'utf8'))
  function check(batch, reports, admitted) {
    assert.deepEqual(run('hold', batch), reports)
    const files = readdirSync(root).filter(name => /^inbox-.*\.json$/.test(name))
    assert.equal(files.length, 1)
    assert.deepEqual(JSON.parse(readFileSync(join(root, files[0]), 'utf8')),
      admitted.map(request => ({ request, finished: false })))
    const trace = [['hold', admitted[0]]]
    assert.deepEqual(dispatches(), trace)

    const state = { recipient, saved: admitted.map(r => r.input.note) }
    const answers = admitted.map(r => ({ id: r.id, answer: r.input.note.number }))
    assert.deepEqual(run('recover'), [...answers, state])
    trace.push(...admitted.map(r => ['recover', r]))
    assert.deepEqual(dispatches(), trace)
    assert.deepEqual(run('recover'), [state])
    assert.deepEqual(dispatches(), trace)
  }
  return { request, check }
}

test('missing text behind a held call leaves the same ID free for correction', t => {
  const { request, check } = history(t)
  const held = request('z', { number: 7, text: 'First' })
  const missing = request('a', { number: 8 })
  const corrected = request('a', { number: 8, text: 'Correction' })
  check([held, missing, corrected], [
    { accepted: 'z' }, { id: 'a', result: 'invalid' }, { id: 'a', result: 'accepted' },
  ], [held, corrected])
})

// Original report: another request with its own ID waits behind the bad one.
// Unknown fields also fail the packed client's strict input check.
test('a refused note leaves no record ahead of a different correction', t => {
  const { request, check } = history(t)
  const held = request('first', { number: 7, text: 'First' })
  const last = request('third', { number: 9, text: 'Correction' })
  check([
    held, request('bad', { number: 8 }),
    request('extra', { number: 8, text: 'Draft', preview: true }),
    { ...last, id: 'wrapper', input: { ...last.input, undeclared: 'field' } }, last,
  ], [
    { accepted: 'first' }, { id: 'bad', result: 'invalid' },
    { id: 'extra', result: 'invalid' }, { id: 'wrapper', result: 'invalid' },
    { id: 'third', result: 'accepted' },
  ], [held, last])
})

test('reject malformed first and later notes without coercion or orphan records', t => {
  const { request, check } = history(t)
  const first = request('first', { number: 0, text: '' })
  const last = request('last', { number: -2, text: 'Last' })
  check([
    request('first', { number: '0', text: '' }), first,
    request('fraction', { number: 1.5, text: 'Fraction' }),
    request('last', { number: -2, text: false }), last,
    request('tail', { number: '4', text: 'Tail' }),
  ], [
    { id: 'first', result: 'invalid' }, { accepted: 'first' },
    { id: 'fraction', result: 'invalid' }, { id: 'last', result: 'invalid' },
    { id: 'last', result: 'accepted' }, { id: 'tail', result: 'invalid' },
  ], [first, last])
})
