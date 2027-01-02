import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Editor } from '../original/editor.mjs'
import { Notes, InvalidNote } from '../../../../examples/notes/whole/Notes.ts'
import { record, inspect } from './record.ts'
import { explain, format } from './explain.ts'
import { explainsDraft } from './Draft.laws.ts'

const text = readFileSync(new URL('../original/draft.fab', import.meta.url), 'utf8')
const file = { path: 'draft.fab', text }
const event = { id: 'one', source: ['editor', 'submitted'], data: { id: 'd', text: ' ' } }
const catalog = { editor: Editor, mine: Notes }
const refusal = { kind: 'failure', error: new InvalidNote() }
const unknown = { kind: 'unknown' }
function room() {
  let stored
  const sent = [], checked = []
  const io = {
    identify: name => ({ editor: 'E', mine: 'A' })[name], mapped() {},
    load: () => stored && JSON.parse(stored), save: (_, data) => { stored = JSON.stringify(data) },
    async send(r) { sent.push(r); return r.target[0] === 'mine' ? refusal : unknown },
    async lookup(r) { checked.push(r); return unknown },
  }
  return { sent, checked, io, read: () => explain(inspect(event.id, io)) }
}

for (const [original, current] of [['closed','closed'],['closed',undefined],['reviewed','closed']])
test(`recover the original #${original} after interruption when the host now reports ${current}`, async () => {
  const {io,read,checked} = room()
  const reports = [], attempts = []
  let ended
  const saved = io.save
  const interrupted = {
    ...io,
    recipientEnded: () => ended,
    report: message => reports.push(message),
    send: async request => { attempts.push(request); return {kind:'notAccepted'} },
    save(key, data) {
      saved(key,data)
      if (data.checkpoint.kind === 'undelivered') throw Error('cut after save')
    },
  }
  assert.equal(await record(file,catalog,event,interrupted),'pending')
  assert.equal(read().calls[0].outcome.kind,'retry')
  ended = original
  await assert.rejects(record(file,catalog,event,interrupted),/cut after save/)
  // The original ending must come from the receipt, not the current host.
  ended = current
  assert.deepEqual(reports,[])
  assert.equal(await record(file,catalog,event,interrupted),'done')
  assert.equal(attempts.length,1)
  assert.deepEqual(checked,[])
  assert.equal(reports.length,1)
  assert.equal(reports[0],`@mine:save was not delivered. Its recipient ended with #${original}.`)
  const view = read()
  assert.deepEqual(view.calls[0].outcome,{kind:'undelivered',ending:original})
  assert.ok(format(view).includes(`draft.fab:3:13  @mine:save was not delivered because the recipient ended with #${original}.`))
  assert.doesNotMatch(format(view),/succeeded|retried/)
})

test('a truthful location does not excuse a false instruction or a swapped explanation', async () => {
  const { sent, io, read } = room()
  await record(file, catalog, event, io)
  const loc = (line, column) => ({ _tag: 'repo', path: file.path, line, column })
  const evidence = { occurrence: event.id, phase: 'editor-wait', saveAt: loc(3, 13),
    editorAt: loc(9, 8), handlerAt: loc(7, 3),
    save: { id: sent[0].id, notebook: 'A', operation: 'save', answer: 'InvalidNote' },
    editor: { id: sent[1].id, notebook: 'E', operation: 'markInvalid' } }
  const report = read()
  assert.equal(explainsDraft(evidence, report), 'pass')
  assert.equal(format(report), [
    'Draft run one', 'draft.fab:3:13  @mine:save returned InvalidNote.',
    'draft.fab:7:3  Entered the InvalidNote handler.',
    'draft.fab:9:8  Waiting for confirmation of @editor:markInvalid.',
    'Original recipient: E', 'Check the original request. Starting a new one could repeat the work.',
  ].join('\n'))
  for (const alter of [
    d => { d.hint = 'Do not check the original request. Start a new one instead.' },
    d => { d.message = 'The editor definitely failed.' },
    d => { d.relatedLocations.refusal.message = '@mine:save succeeded.' },
    d => { d.relatedLocations.handler.location = evidence.saveAt },
    d => { d.relatedLocations.handler.message = 'The flow skipped the InvalidNote handler.' },
  ]) {
    const bad = structuredClone(report)
    alter(bad.diagnostics[0])
    assert.equal(explainsDraft(evidence, bad), 'fail')
  }
  const wrong = structuredClone(report)
  wrong.calls[1].notebook = 'B'
  assert.equal(explainsDraft(evidence, wrong), 'fail')
  wrong.diagnostics[0].location = evidence.saveAt
  assert.equal(explainsDraft(evidence, wrong), 'fail')
  assert.equal(explainsDraft(evidence, read()), 'pass')
})

test('move only the handler and editor call; find the real tokens, not a comment or column guess', async () => {
  const { io, read } = room()
  const moved = text.replace('  on InvalidNote', '\n     on InvalidNote')
    .replace('    -> @editor:markInvalid', '    // @editor:markInvalid\n      -> @editor:markInvalid').replaceAll('\n', '\r\n')
  await record({ ...file, text: moved }, catalog, event, io)
  const d = read().diagnostics[0]
  const point = ({ line, column }) => [line, column]
  assert.deepEqual(point(d.location), [11, 10])
  assert.deepEqual(point(d.relatedLocations.handler.location), [8, 6])
  assert.deepEqual(point(d.relatedLocations.refusal.location), [3, 13])
})

test('a failed checkpoint write does not advance the explanation or deliver an editor call', async () => {
  const { io, sent, checked, read } = room()
  const save = io.save
  io.save = (...args) => { if (sent.length) throw new Error('disk stopped'); save(...args) }
  await assert.rejects(record(file, catalog, event, io), /disk stopped/)
  assert.equal(sent.length, 1)
  assert.deepEqual(read().calls.map(c => c.outcome), [{ kind: 'waiting' }])
  io.save = save
  io.lookup = async r => { checked.push(r); return refusal }
  await record(file, catalog, event, io)
  assert.deepEqual(checked, [sent[0]])
  assert.deepEqual(sent.map(r => r.target[1]), ['save', 'markInvalid'])
  assert.deepEqual(read().calls.map(c => c.outcome.kind), ['refusal', 'waiting'])
})

test('not accepted is distinct from unconfirmed, including in the human report', async () => {
  const { io, read } = room()
  io.send = async () => ({ kind: 'notAccepted' })
  await record(file, catalog, event, io)
  const report = read()
  assert.equal(report.diagnostics[0].code, 'fabsh/not-accepted')
  assert.match(format(report), /@mine:save was not accepted/)
  assert.doesNotMatch(format(report), /Waiting/)
})

test('an invalid refusal mapping reports the bad read before any call or history', async () => {
  const { io, sent, checked } = room()
  const bad = text.replace('draftId: $draft.id }', 'draftId: $typo.id }')
  await assert.rejects(record({ ...file, text: bad }, catalog, event, io), error =>
    error._tag === 'UnknownName' && error.diagnostic.fields.location.line === 8)
  assert.deepEqual([sent, checked, inspect('one', io)], [[], [], undefined])
})
