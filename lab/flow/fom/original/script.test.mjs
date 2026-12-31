import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Notes, InvalidNote } from '../../../../examples/notes/whole/Notes.ts'
import { compile, run } from '../fom.ts'
import { Editor } from './editor.mjs'

const definition = compile(readFileSync(new URL('draft.fab', import.meta.url), 'utf8'), { editor: Editor, mine: Notes })
const event = { id: 'one', source: ['editor', 'submitted'], data: { id: 'd', text: ' ' } }
const unknown = { kind: 'unknown' }, rejected = { kind: 'notAccepted' }
const refusal = { kind: 'failure', error: new InvalidNote() }

function job(answer, submission = event) {
  const bindings = { editor: 'E', mine: 'A' }, sends = [], reads = []
  let saved
  const io = {
    identify: alias => bindings[alias], mapped() {},
    load: () => saved && JSON.parse(saved), save: (_, row) => { saved = JSON.stringify(row) },
    async send(r) { sends.push(r); return answer },
    async lookup(r) { reads.push(['current', r]); return unknown },
    async lookupOriginal(r) { reads.push(['original', r]); return rejected },
  }
  return { io, bindings, sends, reads, restart: () => run(definition, submission, io) }
}

test('only a waiting call can use lookupOriginal, including a lost editor reply', async () => {
  const { restart, bindings, sends, reads, io } = job(unknown)
  assert.equal(await restart(), 'pending')
  const save = structuredClone(sends[0])
  assert.equal(await restart(), 'pending')
  assert.deepEqual(reads, [['current', save]])
  bindings.mine = 'B'
  for (let i = 0; i < 2; i++) {
    assert.equal(await restart(), 'pending')
    assert.deepEqual(sends, [save])
    assert.deepEqual(reads.at(-1), ['original', save])
  }
  io.lookupOriginal = async r => { reads.push(['original', r]); return refusal }
  assert.equal(await restart(), 'pending')
  assert.deepEqual(reads, [['current', save], ...Array(3).fill(['original', save])])
  assert.equal(sends.length, 2)
  const mark = structuredClone(sends[1])
  assert.deepEqual([mark.target, mark.input, mark.notebook], [['editor', 'markInvalid'], { draftId: 'd' }, 'E'])
  // Both lookups would say unknown. Only the recorded route distinguishes them.
  io.lookupOriginal = async r => { reads.push(['original', r]); return unknown }
  assert.equal(await restart(), 'pending')
  assert.deepEqual(reads.slice(4), [['current', mark]])
  assert.deepEqual(sends, [save, mark])
  bindings.editor = 'another editor'
  io.lookupOriginal = async r => { reads.push(['original', r]); return { kind: 'success', value: true } }
  assert.equal(await restart(), 'done')
  assert.equal(await restart(), 'done')
  assert.deepEqual(reads.slice(4), [['current', mark], ['original', mark]])
  assert.deepEqual(sends, [save, mark])
})

test('a lost markSaved reply can settle at the unchanged editor without an old-address route', async () => {
  const text = 'check src/cart.ts'
  const { restart, bindings, sends, reads, io } = job(unknown, { ...event, data: { id: 'd', text } })
  assert.equal(await restart(), 'pending')
  bindings.mine = 'B'
  io.lookupOriginal = async r => { reads.push(['original', r]); return { kind: 'success', value: { id: 7, text } } }
  assert.equal(await restart(), 'pending')
  const [save, mark] = structuredClone(sends)
  assert.equal(sends.length, 2)
  assert.deepEqual([mark.target, mark.input, mark.notebook], [['editor', 'markSaved'], { draftId: 'd', noteId: 7 }, 'E'])
  assert.deepEqual(reads, [['original', save]])
  delete io.lookupOriginal
  io.lookup = async r => { reads.push(['current', r]); return { kind: 'success', value: true } }
  assert.equal(await restart(), 'done')
  assert.equal(await restart(), 'done')
  assert.deepEqual(reads, [['original', save], ['current', mark]])
  assert.deepEqual(sends, [save, mark])
})

test('a moved name grants neither a retry nor a lookup for an explicitly unaccepted send', async () => {
  const { restart, bindings, sends, reads } = job(rejected)
  assert.equal(await restart(), 'pending')
  bindings.mine = 'B'
  assert.equal(await restart(), 'pending')
  assert.equal(sends.length, 1)
  assert.deepEqual(reads, [])
  bindings.mine = 'A'
  assert.equal(await restart(), 'pending')
  assert.deepEqual(sends, [sends[0], sends[0]])
  assert.deepEqual(reads, [])
})
