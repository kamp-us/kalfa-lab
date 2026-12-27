import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileJournal } from '@kampus/tea/node'

const reproduce = process.argv[2] === '--reproduce'
const message = value => ({ _tag: 'part', value })
const command = join(import.meta.dirname, 'command.ts')

async function trial(checkpoints, first) {
  const second = 3 - first
  const dir = mkdtempSync(join(import.meta.dirname, 'trial-'))
  const write = (part, text) => writeFileSync(join(dir, `input-${part}`), text)
  const trace = join(dir, 'trace')
  let delivery
  let previous = []
  const stored = [null, null, null]
  const parts = []
  async function boot(action) {
    writeFileSync(trace, '')
    const applied = action === first ? 0 : action === second ? 1 : 2
    const interval = checkpoints.includes(applied) ? 1 : 1000
    const child = spawnSync(process.execPath, [command, String(interval), String(action)],
      { cwd: dir, encoding: 'utf8', timeout: 10000 })
    assert.ifError(child.error)
    assert.equal(child.status, action === 'inspect' ? 19 : 16 + action, child.stderr)
    const [lookup, ...reads] = readFileSync(trace, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    assert(Number.isSafeInteger(lookup.delivery))
    delivery ??= lookup.delivery
    assert.equal(lookup.delivery, delivery)
    assert.equal(lookup.writtenBeforeLookup, checkpoints.includes(applied) ? 2 * applied + 1 : null,
      'checkpoint must be written on the intended boot before looking up answers')
    assert.deepEqual(lookup.kept.map(entry => entry?.part), [1, 2, 3], 'incomplete lookup trace')
    const kept = lookup.kept.map(entry => entry.result)
    if (action !== 'inspect') {
      assert.deepEqual(kept, stored, 'unexpected lookup before saving a part')
      const value = action === first ? 'milk' : 'bread'
      assert.deepEqual(reads, [{ read: action, value }])
      stored[action - 1] = message(value)
      parts.push(action)
    }

    const log = await fileJournal(join(dir, 'book'), { fenced: true }).read('["trial","log"]', 0)
    assert.equal(log._tag, 'read')
    const entries = log.entries.map(e => e.record)
    assert.deepEqual(entries.slice(0, previous.length), previous)
    previous = entries
    const frames = entries.map(line => JSON.parse(line))
    const rows = frames.map(frame => frame.record)
    assert.equal(rows[0]._tag, 'birth')
    assert.deepEqual(rows[0].owed, [{ _tag: 'effect_owed', id: delivery, effect: { _tag: 'work' } }])
    assert(!rows.some(r => r._tag === 'confirmed'))
    const messages = rows.filter(r => r._tag === 'message')
    assert.deepEqual(messages.map(r => JSON.parse(r.id)), parts.map(p => ['answer', delivery, 'part', p]))
    assert.deepEqual(messages.map(r => r.msg), parts.map(p => stored[p - 1]))
    assert.deepEqual(rows.map(r => r._tag), ['birth', ...parts.flatMap((_, i) =>
      i < applied ? ['message', 'applied'] : ['message'])])
    assert.deepEqual(rows.filter(r => r._tag === 'applied').map(r => r.sourceId),
      messages.slice(0, applied).map(r => r.id))
    const snapshots = frames.filter(frame => frame.snapshot).map(frame => [frame.seq, frame.snapshot])
    assert.deepEqual(snapshots, checkpoints.filter(n => n <= applied).map(n => [
      2 * n + 1, { through: 2 * n, state: { applied: n } },
    ]), 'wrong checkpoint history')
    return { kept, reads }
  }

  write(first, 'milk')
  await boot(first)
  write(first, 'rice')
  write(second, 'bread')
  await boot(second)
  write(second, 'tea')
  const { kept, reads } = await boot('inspect')
  assert.equal(kept[2], null, 'part 3 was never saved')
  assert.deepEqual(kept[second - 1], stored[second - 1])
  const missing = kept[first - 1] === null
  if (!missing) assert.deepEqual(kept, stored)
  assert.deepEqual(reads, missing ? [{ read: first, value: 'rice' }] : [])
  console.log(`checkpoint after [${checkpoints}], saved ${first} then ${second}: ${missing ? `missing part ${first}; reread rice` : 'both returned; no reread'}`)
  return missing ? first : null
}

const misses = []
for (const checkpoints of [[], [1], [2], [1, 2]]) {
  for (const first of [1, 2]) misses.push(await trial(checkpoints, first))
}
assert.deepEqual(misses, reproduce ? [null, null, null, null, 1, 2, 1, 2] : Array(8).fill(null),
  reproduce ? 'observations differ from the predicted 0.44.0 failure' : 'a saved answer was unavailable to the same unfinished command')
