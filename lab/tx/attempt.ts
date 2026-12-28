// Same file boundary as packages/program/test/restart.ts, including refused answers.
import assert from "node:assert/strict"
import { appendFileSync } from "node:fs"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { Effect, Result } from "effect"
import { Book, CannotClear, cases, using } from "./Book.ts"

const [, , dir, name, cut, notice, phase] = process.argv
const mode = cases.find(c => c === name)
assert(mode)
const live = using(mode, notice === "notice", fail => appendFileSync(`${dir}/runs`, `${phase}:${fail}\n`))
const journal = fileJournal(`${dir}/log`, { fenced: true })
const snapshot = Effect.promise(async () => {
  const log = await journal.read(JSON.stringify(["Book", "log"]), 0)
  assert.equal(log._tag, "read")
  return log.entries.map(e => JSON.parse(e.record).record)
})

await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const host = yield* open(Book, live, {
    ...journal,
    appendFenced: async (stream, batch, expected) => {
      const answer = batch.some(line => {
        const m = JSON.parse(line).record.msg
        return m?.cmd?.id === "held" && ["step_err", "step_ok"].includes(m._tag)
      })
      if (phase === "stop" && answer) {
        if (cut === "after") assert.equal((await journal.appendFenced(stream, batch, expected))._tag, "appended")
        process.exit(17)
      }
      return journal.appendFenced(stream, batch, expected)
    },
  })
  const held = host.client("held").operations.saveDraft({ fail: mode !== "ok" })
  if (phase === "stop") {
    yield* Effect.result(held)
    assert.fail("missed the answer append")
  }

  // Reopen must finish recovery before the caller even asks again.
  const state = Effect.all(host.client().outputs)
  const seen = yield* state
  const records = yield* snapshot
  const result = yield* Effect.result(held)
  if (Result.isFailure(result)) assert(result.failure instanceof CannotClear)
  const reply = Result.isFailure(result) ? result.failure._tag : result.success
  assert.deepEqual(yield* state, seen)
  assert.deepEqual(yield* snapshot, records)
  // On the second reopen, look up *both* requests. In the success case their inputs match.
  const fresh = yield* host.client("fresh").operations.saveDraft({ fail: false })
  if (phase === "repeat") {
    assert.deepEqual(yield* state, seen)
    assert.deepEqual(yield* snapshot, records)
  }
  console.log(JSON.stringify({ seen, records, reply, fresh }))
})).pipe(Effect.timeout("6 seconds")))
