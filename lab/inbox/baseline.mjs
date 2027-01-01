import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeSync } from 'node:fs'
import { setImmediate } from 'node:timers/promises'
import { Effect, Schema } from 'effect'
import { Program, State } from '@kalfa/program'
import { open } from '@kalfa/program/lab'
import { fileJournal } from '@kampus/tea/node'

const [, script, phase, dir] = process.argv
if (!phase) {
  const root = mkdtempSync('./baseline-')
  try {
    for (const stage of ['held', 'reopen1', 'reopen2']) {
      const child = spawnSync(process.execPath, [script, stage, root], { stdio: 'inherit', timeout: 10000 })
      if (child.error) throw child.error
      assert.equal(child.status, stage === 'held' ? 73 : 0, stage)
    }
  } finally { rmSync(root, { recursive: true }) }
} else {
  const journal = fileJournal(`${dir}/journal`, { fenced: true })
  const trace = `${dir}/entries`
  const entered = Promise.withResolvers(), encoding = Promise.withResolvers()
  const list = Schema.Array(Schema.Int)
  const feedback = Program.make('Feedback', {
    args: {}, events: {}, outputs: { saved: list },
    operations: { save: { input: Schema.Struct({ n: Schema.Int }), success: Schema.Int, error: Schema.Never } },
  })
  const live = feedback.implement(Effect.fn(function* () {
    const { saved } = yield* State.Struct({ saved: State.make(list, []) })
    const save = Effect.fn(function* ({ n }) {
      appendFileSync(trace, `${phase}:${n}\n`)
      if (phase === 'held' && n === 7) {
        entered.resolve()
        yield* Effect.never
      }
      yield* saved.update(ns => [...ns, n])
      return n
    })
    return { operations: { save }, outputs: { saved: saved.get } }
  }))

  async function report(details) {
    const log = await journal.read('["Feedback","log"]', 0)
    assert.equal(log._tag, 'read')
    const records = log.entries.map(e => JSON.parse(e.record).record)
    const applied = new Set(records.filter(r => r._tag === 'applied').map(r => r.sourceId))
    const messages = records.filter(r => r._tag === 'message')
    const calls = messages.filter(r => r.msg._tag === 'call').map(r => r.msg.id)
    const answers = messages.filter(r => ['step_ok', 'step_err'].includes(r.msg._tag))
      .map(r => ({ id: r.msg.cmd.id, kind: r.msg._tag, applied: applied.has(r.id) }))
    const entries = readFileSync(trace, 'utf8').trim().split('\n')
    writeSync(1, JSON.stringify({ phase, pid: process.pid, ...details, head: log.head, calls, answers, entries }) + '\n')
  }

  await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* open(feedback, live, journal)
    if (phase !== 'held') {
      const saved = yield* host.client().outputs.saved
      return yield* Effect.promise(() => report({ saved }))
    }
    yield* Effect.promise(async () => {
      const settled = []
      const submit = (id, input) => Effect.runPromiseExit(host.client(id).operations.save(input))
        .then(exit => settled.push([id, exit._tag]))
      submit('7', { n: 7 })
      await entered.promise
      // Packed lab encodes the input before forking the serialized turn.
      submit('8', { get n() { encoding.resolve(); return 8 } })
      await encoding.promise
      await setImmediate()
      await report({ input8Read: true, settled })
      assert.deepEqual(settled, [])
      process.exit(73) // no release, scope close or graceful shutdown
    })
  })))
}
