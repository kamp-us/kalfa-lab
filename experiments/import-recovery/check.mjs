import assert from 'node:assert/strict'
import { memoryJournal } from '@kampus/tea/mem'
import { Effect } from 'effect'
import { Notes } from './Notes.ts'
import { ImportNotes, Markdown, Rules } from './Import.ts'
import { open as original } from './original/lab.js'
import { open as candidate } from './dist/lab.js'

const wrong = process.argv.includes('--wrong-handler')
const cuts = ['none', 'before answer', 'lost answer', 'before apply', 'lost apply', 'before confirm', 'lost confirm']
const histories = wrong ? [['wrong handler', original, candidate]] : [
  ...(process.env.EVERY === '1' ? [] : [['original', original, original]]),
  ['numbered', candidate, candidate], ['upgrade', original, candidate],
]
for (const [name, start, resume] of histories) {
  const reread = []
  for (const cut of cuts) {
    const base = memoryJournal({ fenced: true })
    let reads = 0, hits = 0
    const journal = {
      ...base,
      read: (...args) => { reads++; return base.read(...args) },
      appendFenced: async (key, rows, expected) => {
        const records = rows.map(row => JSON.parse(row).record)
        const phase = records.some(r => r.msg?._tag === 'init_ok') ? 'answer'
          : records.some(r => r._tag === 'applied') ? 'apply'
          : records.some(r => r._tag === 'confirmed') ? 'confirm' : undefined
        const append = () => base.appendFenced(key, rows, expected)
        if (!phase || hits || !cut.endsWith(phase)) return append()
        hits++
        const lost = cut.startsWith('lost')
        if (lost) assert.equal((await append())._tag, 'appended')
        return { _tag: 'journal_io', operation: 'append', uncertain: lost, message: cut }
      },
    }
    const files = []
    const attempt = (open, store, retry) => Effect.runPromise(
      Effect.flatMap(open(Notes, ImportNotes, store), h => h.client().outputs.active).pipe(
        Effect.provideService(Markdown, path => {
          files.push(path)
          if (path === 'notes.md') return [retry ? 'rice' : 'cart']
          return [retry ? 'deny' : 'allow']
        }),
        Effect.provideService(Rules, lines => lines[0] === 'allow'), Effect.scoped,
        Effect.result, Effect.timeout('5 seconds'),
      ),
    )
    const first = await attempt(start, journal, false)
    assert.deepEqual(files, ['notes.md', 'policy.md'])
    assert.equal(hits, cut === 'none' ? 0 : 1)
    const cart = [{ id: 7, text: 'cart' }]
    if (cut === 'none') {
      assert.deepEqual(first.success, cart)
      console.log(name, 'reads on creation:', reads, 'reopening build checkpoint interval:', process.env.EVERY)
    } else {
      assert.equal(first.failure._tag, 'StoreFailed')
      assert.equal(first.failure.operation, 'save')
    }
    const log = await base.read('["Notes","log"]', 0)
    assert.equal(log._tag, 'read')
    const rows = log.entries.map(e => JSON.parse(e.record))
    if (name === 'numbered' && process.env.EVERY === '1' && cut === 'lost apply') {
      assert(rows.some(r => r.snapshot), 'expected an actual checkpoint before restart')
    }
    const saved = rows.some(r => r.record.msg?._tag === 'init_ok')
    assert.equal(saved, cut !== 'before answer')
    const confirmed = rows.some(r => r.record._tag === 'confirmed')
    files.length = 0
    const second = await attempt(resume, base, true)
    if (!saved || (wrong && !confirmed)) {
      assert.equal(second.failure._tag, 'PolicyRejected')
      assert.deepEqual(files, ['notes.md', 'policy.md'])
      if (saved) reread.push(cut)
    } else {
      assert.deepEqual(second.success, cart)
      assert.deepEqual(files, [])
    }
  }
  assert.deepEqual(reread, wrong ? ['lost answer', 'before apply', 'lost apply', 'before confirm'] : [])
  console.log(name, 'saved imports reread:', reread)
}
