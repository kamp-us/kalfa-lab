import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { Schema } from 'effect'
import { Program } from '@kalfa/program'
import { compile, run } from './fom.ts'
import { start } from './overnight.ts'
import { comment } from '../replay.mjs'

const file = readFileSync(new URL('./overnight.fab', import.meta.url), 'utf8')

test('another well-typed Feedback operation must not turn a refusal into a new comment', t => {
  const parent = mkdtempSync(join(import.meta.dirname, 'rejected-'))
  t.after(() => rmSync(parent, { recursive: true, force: true }))
  const again = file.replace('commentId: $comment.id, reason: .reason',
    'id: $comment.revision, revision: $comment.id, url: $comment.url, body: .reason')
    .replace('@pr:flag', '@pr:receive')
  const dir = join(parent, 'unopened')
  assert.throws(() => start(dir, undefined, {}, again), /flag/)
  assert.equal(existsSync(dir), false)
})

test('a saved direct refusal retains decoded numbers and its class on retry and lookup', async () => {
  class Decision extends Schema.TaggedError()('Decision', { code: Schema.NumberFromString }) {}
  const end = input => ({ input, success: Schema.Boolean, error: Schema.Never })
  const data = Schema.Struct({ id: Schema.String })
  const room = { pr: Program.make('Review', {
    args: {}, outputs: {}, events: { commented: data },
    operations: { flag: end(Decision), verify: end(data), propose: { input: data, success: data, error: Decision } },
  }) }
  const source = `on @pr#commented (
    -> @pr:propose -> @pr:verify
    on Decision -> @pr:flag
  )`
  const event = { id: 'entry', source: ['pr', 'commented'], data: { id: 'one' } }
  let disk, id
  const seen = []
  function record(method, request) {
    assert.ok(request.input instanceof Decision)
    assert.equal(request.input.code, 7)
    id ??= request.id
    assert.equal(request.id, id)
    seen.push(method)
  }
  const attempt = () => run(compile(source, room), event, {
    identify: () => 'review', mapped: () => assert.fail('direct route'),
    save: (_, state) => { disk = JSON.stringify(state) }, load: () => disk && JSON.parse(disk),
    async send(request) {
      if (request.target[1] === 'propose') return { kind: 'failure', error: new Decision({ code: 7 }) }
      record('send', request)
      return { kind: seen.length === 1 ? 'notAccepted' : 'unknown' }
    },
    async lookup(request) {
      record('lookup', request)
      return { kind: 'success', value: true }
    },
  })
  assert.equal(await attempt(), 'pending')
  assert.equal(await attempt(), 'pending')
  assert.equal(await attempt(), 'done')
  assert.deepEqual(seen, ['send', 'send', 'lookup'])
})
