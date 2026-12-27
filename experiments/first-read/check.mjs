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
    if (stop || phase === 'deny') assert.equal(child.stdout, '')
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
    return { rows, reads, messages, recorded, imports, confirmed, applied, id: state.notebook, init: owed[0].id }
  }
  return { write, run, inspect }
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
        assert(!first.applied.includes(first.messages.at(-1)?.id))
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
        assert.equal(second.imports.length, 1)
        assert.deepEqual(second.imports[0].msg.cells['["notes"]'], notes)
        const ids = second.messages.map(r => r.id)
        assert(ids.every(id => typeof id === 'string' && id.length > 0))
        assert.equal(new Set(ids).size, ids.length)
        assert.deepEqual(second.applied, ids)
        assert.deepEqual(second.confirmed, second.rows.flatMap(r => r.owed ?? []).map(cmd => cmd.id))
        assert.equal(second.confirmed.length, 2)
        assert.equal(second.confirmed[0], first.init)
        assert.deepEqual(run('inspect'), after)
        assert.deepEqual(await inspect(), second)
        t.diagnostic(`${reads.filter(r => r.path === 'notes.md').length} source reads; ${notes[0].text} 7, milk ${saved.id}`)
      })
    }
  }

  test(`${version}: inspect the journal immediately after Policy says no`, async t => {
    const { write, run, inspect } = fixture(version)
    write(policy('deny'))
    run('deny')
    const denied = await inspect()
    assert.deepEqual(denied.reads, [source(original), policy('deny')])
    assert.deepEqual(denied.confirmed, [])
    assert.deepEqual(denied.messages.map(r => r.msg), remembers ? [{ _tag: 'source_read', lines: original }] : [])
    const retained = JSON.stringify(denied.rows).includes('cart')
    assert.equal(retained, remembers)
    t.diagnostic(`PolicyRejected, no completed import, source text in journal: ${retained}`)
  })
}
