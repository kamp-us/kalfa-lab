import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileJournal } from '@kampus/tea/node'

const original = ['cart', 'login']
const changed = ['rice']
const source = lines => ({ path: 'notes.md', lines })
const policy = value => ({ path: 'policy.md', lines: [value] })

function fixture(version) {
  const dir = mkdtempSync(join(import.meta.dirname, 'book-'))
  const write = ({ path, lines }) => writeFileSync(join(dir, path), lines.join('\n'))
  write(source(original))
  write(policy('allow'))
  const run = phase => {
    const child = spawnSync(process.execPath, [join(version, 'attempt.ts'), dir, phase],
      { encoding: 'utf8', timeout: 10000 })
    assert.ifError(child.error)
    const stop = ['read', 'source_read', 'init_ok'].includes(phase)
    assert.equal(child.status, stop ? 17 : 0, child.stderr)
    if (stop || phase === 'deny' || phase === 'invalid') assert.equal(child.stdout, '')
    else return JSON.parse(child.stdout)
  }
  const inspect = async () => {
    const log = await fileJournal(dir, { fenced: true }).read('["Notes","log"]', 0)
    assert.equal(log._tag, 'read')
    const rows = log.entries.map(e => JSON.parse(e.record).record)
    const births = rows.filter(r => r._tag === 'birth')
    assert.equal(births.length, 1)
    const [{ state, owed }] = births
    assert.equal(state.cells, null)
    assert.equal(owed.length, 1)
    assert.equal(owed[0].effect._tag, 'init')
    assert(Number.isSafeInteger(owed[0].id))
    assert(typeof state.notebook === 'string' && state.notebook.length > 0)
    const reads = readFileSync(join(dir, 'reads'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
    const messages = rows.filter(r => r._tag === 'message')
    const recorded = messages.filter(r => r.msg._tag === 'source_read')
    const imports = messages.filter(r => r.msg._tag === 'init_ok')
    const confirmed = rows.filter(r => r._tag === 'confirmed').map(r => r.event.id)
    const applied = rows.filter(r => r._tag === 'applied').map(r => r.sourceId)
    const init = owed[0].id
    for (const answer of recorded) assert.deepEqual(JSON.parse(answer.id), ['answer', init, 'part', 1])
    for (const answer of imports) assert.deepEqual(JSON.parse(answer.id), ['answer', init, 0])
    return { rows, reads, messages, recorded, imports, confirmed, applied, id: state.notebook, init }
  }
  return { write, run, inspect }
}

function checkRefusal(history, savedLines) {
  const text = JSON.stringify(history.rows)
  assert.deepEqual(history.confirmed, [])
  assert.deepEqual(history.messages.map(r => r.msg), savedLines ? [{ _tag: 'source_read', lines: savedLines }] : [])
  for (const line of [...original, ...changed]) {
    assert.equal(text.includes(line), savedLines?.includes(line) ?? false, `unexpected retention of ${line}`)
  }
  assert(!text.includes('[\\"notes\\"]'))
}

function completed(history, want, saved) {
  const { messages, recorded, imports, confirmed, applied, rows } = history
  assert.deepEqual(messages.map(r => r.msg._tag), [
    ...(recorded.length ? ['source_read'] : []), 'init_ok', 'call', 'step_ok',
  ])
  assert.deepEqual(imports[0].msg.cells, { '["ids"]': saved.id, '["notes"]': want, '["policy"]': true })
  const [call, answer] = messages.slice(-2)
  const { id } = call.msg
  assert(typeof id === 'string' && id.length > 0, 'missing Save request ID')
  assert.deepEqual(JSON.parse(call.id), ['caller', id])
  assert.deepEqual(call.msg.input, { text: 'milk' })
  assert.equal(call.msg.operation, 'save')
  assert.equal(answer.msg.cmd.id, id)
  assert.deepEqual(answer.msg.value.reply, saved)
  const commands = rows.flatMap(r => r.owed ?? []).map(cmd => cmd.id)
  assert.equal(commands.length, 2)
  assert(Number.isSafeInteger(commands[1]) && commands[1] !== history.init)
  assert.deepEqual(JSON.parse(answer.id), ['answer', commands[1], 0])
  assert.deepEqual(confirmed, commands)
  assert.deepEqual(applied, messages.map(r => r.id))
}

for (const version of ['current', 'proposed']) {
  const remembers = version === 'proposed'
  for (const stop of remembers ? ['read', 'source_read', 'init_ok'] : ['read', 'init_ok']) {
    for (const next of [original, changed]) {
      test(`${version}: exit at ${stop}, ${next === changed ? 'changed' : 'same'} file`, async t => {
        const { write, run, inspect } = fixture(version)
        const complete = stop === 'init_ok'
        const hasSource = remembers && stop !== 'read'
        const before = [source(original)]
        if (complete) before.push(policy('allow'))
        run(stop)
        const first = await inspect()
        assert.deepEqual(first.reads, before)
        assert.deepEqual(first.confirmed, [])
        assert.deepEqual(first.messages.map(r => r.msg._tag), [
          ...(hasSource ? ['source_read'] : []), ...(complete ? ['init_ok'] : []),
        ])
        if (hasSource) assert.deepEqual(first.recorded[0].msg.lines, original)
        if (first.messages.length) assert(!first.applied.includes(first.messages.at(-1).id))
        write(source(next))
        if (complete) write(policy('deny'))
        const want = complete || hasSource ? original : next
        const notes = want.map((text, i) => ({ id: 7 + i, text }))
        const saved = { id: 7 + notes.length, text: 'milk' }
        const after = [...notes, saved]
        const result = run('save')
        const second = await inspect()
        const reads = before.concat(stop === 'read' ? [source(next)] : [], complete ? [] : [policy('allow')])
        assert.deepEqual(second.reads, reads, 'unexpected physical read')
        assert.deepEqual(result, { before: notes, saved, after })
        assert.equal(second.id, first.id)
        assert.deepEqual(second.rows.slice(0, first.rows.length), first.rows)
        assert.deepEqual(second.recorded.map(r => r.msg.lines), remembers ? [want] : [])
        completed(second, notes, saved)
        assert.deepEqual(run('inspect'), after)
        assert.deepEqual(await inspect(), second)
        t.diagnostic(`${reads.filter(r => r.path === 'notes.md').length} source reads; ${notes[0].text} 7, milk ${saved.id}`)
      })
    }
  }

  test(`${version}: denial after a stop, then a correction`, async () => {
    const { write, run, inspect } = fixture(version)
    run(remembers ? 'source_read' : 'read')
    const stopped = await inspect()
    assert.deepEqual(stopped.reads, [source(original)])
    assert.deepEqual(stopped.confirmed, [])
    assert.deepEqual(stopped.messages.map(r => r.msg), remembers ? [{ _tag: 'source_read', lines: original }] : [])
    write(source(changed))
    write(policy('deny'))
    run('deny')
    const denied = await inspect()
    const retryReads = remembers ? [] : [source(changed)]
    const reads = [source(original), ...retryReads, policy('deny')]
    assert.deepEqual(denied.reads, reads)
    assert.deepEqual(denied.messages, stopped.messages)
    assert.equal(denied.id, stopped.id)
    checkRefusal(denied, remembers ? original : undefined)
    write(policy('allow'))
    const notes = (remembers ? original : changed).map((text, i) => ({ id: 7 + i, text }))
    const saved = { id: 7 + notes.length, text: 'milk' }
    assert.deepEqual(run('save'), { before: notes, saved, after: [...notes, saved] })
    const allowed = await inspect()
    assert.equal(allowed.id, stopped.id)
    assert.deepEqual(allowed.reads, [...reads, ...retryReads, policy('allow')])
    assert.deepEqual(allowed.recorded, stopped.recorded)
    completed(allowed, notes, saved)
  })

  test(`${version}: retry the same notebook after fixing a blank line`, async () => {
    const { write, run, inspect } = fixture(version)
    const invalid = ['cart', ' ']
    write(source(invalid))
    run('invalid')
    const first = await inspect()
    assert.deepEqual(first.reads, [source(invalid)])
    checkRefusal(first, remembers ? invalid : undefined)
    write(source(changed))
    if (remembers) {
      run('invalid')
      const again = await inspect()
      assert.equal(again.id, first.id)
      assert.deepEqual(again.reads, first.reads)
      checkRefusal(again, invalid)
    } else {
      const notes = [{ id: 7, text: 'rice' }]
      const saved = { id: 8, text: 'milk' }
      assert.deepEqual(run('save'), { before: notes, saved, after: [...notes, saved] })
      const again = await inspect()
      assert.equal(again.id, first.id)
      assert.deepEqual(again.reads, [source(invalid), source(changed), policy('allow')])
      completed(again, notes, saved)
    }
  })

  test(`${version}: inspect the journal immediately after Policy says no`, async t => {
    const { write, run, inspect } = fixture(version)
    write(policy('deny'))
    run('deny')
    const denied = await inspect()
    assert.deepEqual(denied.reads, [source(original), policy('deny')])
    checkRefusal(denied, remembers ? original : undefined)
    const retained = JSON.stringify(denied.rows).includes('cart')
    t.diagnostic(`PolicyRejected, no completed import, source text in journal: ${retained}`)
  })
}
