import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { Editor } from '../original/editor.mjs'
import { Notes, InvalidNote } from '../../../../examples/notes/whole/Notes.ts'
import { compile, run } from '../fom.ts'
import { record, inspect } from './record.ts'

const file = { path: 'draft.fab', text: readFileSync(new URL('../original/draft.fab', import.meta.url), 'utf8') }
const catalog = { editor: Editor, mine: Notes }
const event = { id: 'one', source: ['editor', 'submitted'], data: { id: 'd', text: ' ' } }

async function trace(recording, access) {
  let saved, mine = 'A'
  const log = []
  const original = async r => {
    log.push(['original', r.notebook, r.id])
    return { kind: 'failure', error: new InvalidNote() }
  }
  const io = {
    identify: key => key === 'mine' ? mine : 'E', mapped() {},
    save(_, value) { saved = JSON.stringify(value) },
    load() {
      if (!saved) return
      if (access === 'restore') this.lookupOriginal = original
      if (access === 'revoke') delete this.lookupOriginal
      return JSON.parse(saved)
    },
    async lookup(r) { log.push(['current', r.notebook, r.id]); return { kind: 'unknown' } },
    async send(r) {
      log.push(['send', r.notebook, r.id])
      return r.notebook === 'A' ? { kind: 'unknown' } : { kind: 'success', value: true }
    },
  }
  const next = () => recording ? record(file, catalog, event, io) : run(compile(file.text, catalog), event, io)
  await next()
  mine = 'B'
  if (access !== 'restore') io.lookupOriginal = original
  const result = await next()
  if (recording) assert.equal(inspect(event.id, { load: () => JSON.parse(saved) }).calls.length, result === 'done' ? 2 : 1)
  return { result, log }
}

for (const access of ['restore', 'revoke', 'unchanged']) {
  test(`${access} original route during load: inspection must not change the next contact`, async () => {
    const plain = await trace(false, access)
    assert.deepEqual(plain.log.map(([kind, name]) => [kind, name]), access === 'revoke'
      ? [['send', 'A']] : [['send', 'A'], ['original', 'A'], ['send', 'E']])
    assert.deepEqual(await trace(true, access), plain)
  })
}
