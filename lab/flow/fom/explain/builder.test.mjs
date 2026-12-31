import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { record, inspect } from './record.ts'
import { Editor } from '../original/editor.mjs'
import { Notes, InvalidNote } from '../../../../examples/notes/whole/Notes.ts'

const file = { path: 'draft.fab', text: readFileSync(new URL('../original/draft.fab', import.meta.url), 'utf8') }
const catalog = { editor: Editor, mine: Notes }
const event = { id: 'e1', source: ['editor', 'submitted'], data: { id: 'd', text: ' ' } }
const unknown = { kind: 'unknown' }, no = { kind: 'notAccepted' }, bad = { kind: 'failure', error: new InvalidNote() }
const saved = { kind: 'success', value: { id: 7, text: 'hi' } }, ok = { kind: 'success', value: true }
const waiting = { kind: 'waiting' }, success = { kind: 'success' }
const loc = (line, column) => ({ _tag: 'repo', path: file.path, line, column })
const row = ({ id, notebook, target }, location, outcome) => ({ id, notebook, target, location, outcome })
const view = (...calls) => ({ occurrence: 'e1', calls })
function host(...replies) {
  const db = new Map(), sent = [], checked = [], original = [], commits = [], before = []
  const reader = { load: id => db.has(id) ? JSON.parse(db.get(id)) : undefined }
  const see = (id = 'e1') => inspect(id, reader)
  const contact = log => async request => { log.push(request); return replies.shift() ?? unknown }
  const io = { ...reader, identify: name => ({ editor: 'E', mine: 'A' })[name], mapped() {},
    save(id, state) { db.set(id, JSON.stringify(state)); commits.push(see(id)) },
    async send(r) { before.push(see()); return contact(sent)(r) }, lookup: contact(checked) }
  const run = (e = event, f = file) => record(f, catalog, e, io)
  return { see, run, io, sent, checked, original, commits, before, lookupOriginal: contact(original) }
}

test('identical drafts can wait on different notebooks; success commits with the next send', async () => {
  const h = host(unknown, saved, unknown, ok)
  assert.equal(h.see(), undefined)
  await h.run({ ...event, id: 'other' })
  assert.equal(await h.run(), 'pending')
  const [other, note, editor] = h.sent
  const first = row(note, loc(3, 13), success)
  const pending = view(first, row(editor, loc(5, 13), waiting))
  assert.deepEqual(h.see('other'), { occurrence: 'other', calls: [row(other, loc(3, 13), waiting)] })
  assert.deepEqual(h.before.slice(1), [view(row(note, loc(3, 13), waiting)), pending])
  assert.deepEqual(h.see(), pending)
  assert.deepEqual(editor.input, { draftId: 'd', noteId: 7 })
  h.see().calls[0].target[0] = 'changed'
  assert.equal(await h.run(), 'done')
  assert.equal(await h.run(), 'done')
  assert.deepEqual(h.see(), view(first, row(editor, loc(5, 13), success)))
  assert.deepEqual(h.checked, [editor])
  assert.equal(h.commits.length, 4)
})

test('moved Notes can only answer via original; shifted refusal and editor survive restart', async () => {
  const h = host(unknown, bad, unknown, ok), moved = { ...file, text: '\n\n' + file.text }
  const run = () => h.run(event, moved)
  await run()
  const [note] = h.sent
  h.io.identify = name => ({ editor: 'E', mine: 'B' })[name]
  assert.equal(await run(), 'pending')
  assert.deepEqual(h.see(), view(row(note, loc(5, 13), waiting)))
  assert.deepEqual(h.checked, [])
  h.io.lookupOriginal = h.lookupOriginal
  await run()
  const editor = h.sent[1]
  const refused = row(note, loc(5, 13), { kind: 'refusal', tag: 'InvalidNote', handler: loc(9, 3) })
  assert.deepEqual(h.original, [note])
  assert.deepEqual(editor.target, ['editor', 'markInvalid'])
  assert.deepEqual(editor.input, { draftId: 'd' })
  assert.deepEqual(h.before[1], view(refused, row(editor, loc(11, 8), waiting)))
  await run()
  assert.deepEqual(h.see(), view(refused, row(editor, loc(11, 8), success)))
  assert.deepEqual(h.checked, [editor])
})

test('only send licenses retry; silence on resend consumes it', async () => {
  const h = host(no, unknown, no, unknown)
  for (let i = 0; i < 4; i++) assert.equal(await h.run(), 'pending')
  const [note] = h.sent, pending = view(row(note, loc(3, 13), waiting))
  assert.deepEqual(h.commits, [pending, view(row(note, loc(3, 13), { kind: 'retry' })), pending])
  assert.deepEqual(h.before, [pending, pending])
  assert.deepEqual(h.checked, [note, note])
  assert.deepEqual(h.see(), pending)
})

test('editor retry updates only its own row across a move of Notes', async () => {
  const h = host(bad, no, unknown, ok)
  await h.run()
  const [note, editor] = h.sent
  const refused = row(note, loc(3, 13), { kind: 'refusal', tag: 'InvalidNote', handler: loc(7, 3) })
  assert.deepEqual(h.see(), view(refused, row(editor, loc(9, 8), { kind: 'retry' })))
  h.io.identify = name => ({ editor: 'E', mine: 'B' })[name]
  await h.run()
  assert.deepEqual(h.see(), view(refused, row(editor, loc(9, 8), waiting)))
})

test('nonmatching event has no history; changed file cannot resume', async () => {
  const h = host(unknown)
  await h.run({ ...event, source: ['editor', 'ignored'] })
  assert.equal(h.see(), undefined)
  await h.run()
  for (const changed of [{ ...file, path: 'other.fab' }, { ...file, text: '\n' + file.text }]) {
    await assert.rejects(h.run(event, changed))
  }
  assert.deepEqual([h.sent.length, h.checked.length, h.commits.length], [1, 0, 1])
})
