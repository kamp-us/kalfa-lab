import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileJournal } from '@kampus/tea/node'
import { Effect } from 'effect'
import { start } from './host.ts'
import { comment } from './replay.mjs'
import { NeedsDecision } from './overnight.ts'

for (const [alias, name, operation] of [['repair', 'Repair', 'propose'], ['verifier', 'Checks', 'verify'], ['pr', 'Feedback', 'flag']]) {
  const cutsToTry = ['reject input', 'lose answer acknowledgement']
  if (alias === 'verifier') cutsToTry.push('lose application acknowledgement')
  for (const failure of cutsToTry) {
    const admitted = failure !== 'reject input'
    const applied = failure === 'lose application acknowledgement'
    test(`${name}: ${failure}`, async t => {
      const dir = mkdtempSync(join(tmpdir(), 'admission-'))
      t.after(() => rmSync(dir, { recursive: true, force: true }))
      const calls = async () => {
        // Opening the observer itself creates directories. Wait until the job owns them.
        const journal = fileJournal(join(dir, 'instances', alias), { fenced: true })
        const log = await journal.read(JSON.stringify([name, 'log']), 0)
        assert.equal(log._tag, 'read')
        return log.entries.flatMap(({ record }) => {
          const msg = JSON.parse(record).record.msg
          return msg?._tag === 'call' && msg.operation === operation ? [msg.id] : []
        })
      }
      let cuts = 0, answerId
      const cut = (key, base) => key !== alias ? base : {
        ...base, async appendFenced(stream, rows, expected) {
          const append = () => base.appendFenced(stream, rows, expected)
          const matches = rows.some(row => {
            const { record } = JSON.parse(row)
            const msg = record.msg
            if (msg?._tag === 'step_ok' && msg.cmd.operation === operation) answerId = record.id
            if (applied) return answerId !== undefined && record._tag === 'applied' && record.sourceId === answerId
            return admitted ? msg?._tag === 'step_ok' && msg.cmd.operation === operation :
              msg?._tag === 'call' && msg.operation === operation
          })
          if (cuts || !matches) return append()
          cuts++
          if (admitted) assert.equal((await append())._tag, 'appended')
          return { _tag: 'journal_io', operation: 'append', uncertain: admitted, message: 'test cut' }
        },
      }
      const entries = [], attempts = []
      const services = {
        prepare(input) {
          entries.push(input)
          return alias === 'pr' ? Effect.fail(new NeedsDecision({ comment: input, reason: 'scope' })) : Effect.succeed('proposal')
        },
        inspect(input) { entries.push(input); return Effect.succeed({ verdict: 'verified', evidence: 'checked' }) },
        observe(kind, req, outcome) { attempts.push([kind, req, outcome.kind]) },
      }
      const first = await start(dir, comment, services, cut)
      assert.equal(cuts, 1)
      const [, original, outcome] = attempts.at(-1)
      assert.equal(original.target[0], alias)
      assert.deepEqual(first.statuses, [applied ? 'done' : 'pending'])
      assert.deepEqual(first.findings, alias === 'verifier' ? undefined : [])
      assert.deepEqual(first.flagged, [])
      assert.deepEqual(await calls(), admitted ? [original.id] : [])
      const expected = alias === 'pr' ? [comment] : [comment, { comment, patch: 'proposal' }]
      assert.deepEqual(entries, expected.slice(0, Number(admitted) + Number(alias !== 'repair')))
      const second = await start(dir, undefined, services)
      const retries = attempts.filter(([, req]) => req.target[0] === alias)
      assert.deepEqual(retries, applied ? [['send', original, 'success']] : [
        ['send', original, admitted ? 'unknown' : 'notAccepted'],
        [admitted ? 'lookup' : 'send', original, 'success'],
      ], JSON.stringify({ outcome, statuses: second.statuses, methods: retries.map(([k]) => k) }))
      assert.deepEqual(await calls(), [original.id])
      assert.deepEqual(entries, expected)
      const flagged = [{ _tag: 'NeedsDecision', comment, reason: 'scope' }]
      const findings = [{ comment, verdict: 'verified', evidence: 'checked' }]
      assert.deepEqual(second, { statuses: ['done'], flagged: alias === 'pr' ? flagged : [], findings: alias === 'pr' ? [] : findings })
      const count = attempts.length
      assert.deepEqual(await start(dir, undefined, services), second)
      assert.equal(attempts.length, count)
      assert.deepEqual(entries, expected)
    })
  }
}
