// Exit either side of the actual file append. Reopen in another process, then check again in a third.
import assert from "node:assert/strict"
import { appendFileSync, readFileSync } from "node:fs"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { Effect } from "effect"
import { Notes, NotesLive } from "./Notes.ts"
import { saveMilk } from "./caller.ts"

const [, , dir, side, phase] = process.argv
const runs = `${dir}/runs`
const id = "held"
const milk = { id: 7, text: "milk" }
const journal = fileJournal(`${dir}/log`, { fenced: true })
const counted = Notes.implement(env => Effect.map(NotesLive(env), h => ({
  outputs: h.outputs,
  operations: { save: Effect.fn(function* (input: { readonly text: string }) {
    appendFileSync(runs, `${phase}\n`)
    return yield* h.operations.save(input)
  }) },
})))

await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const host = yield* open(Notes, counted, {
    ...journal,
    appendFenced: async (stream, batch, expected) => {
      const answer = batch.some(line => JSON.parse(line).record.msg?._tag === "step_ok")
      if (phase === "stop" && answer) {
        if (side === "after") assert.equal((await journal.appendFenced(stream, batch, expected))._tag, "appended")
        process.exit(17)
      }
      return journal.appendFenced(stream, batch, expected)
    },
  })
  if (phase === "stop") {
    yield* saveMilk(host.client(id))
    assert.fail("missed the file write")
  }
  // Recovery must finish the first Save with no caller. Then replay an old ID after a later edit.
  const active = host.client().outputs.active
  assert.deepEqual(yield* active, phase === "recover" ? [milk] : [milk, { ...milk, id: 8 }])
  const before = yield* Effect.promise(() => journal.read(JSON.stringify(["Notes", "log"]), 0))
  assert.equal(before._tag, "read")
  assert.equal(yield* saveMilk(host.client(id)), 7)
  assert.deepEqual(yield* Effect.promise(() => journal.read(JSON.stringify(["Notes", "log"]), 0)), before)
  const rows = before.entries.map(e => JSON.parse(e.record).record)
  const answers = rows.filter(r => r.msg?._tag === "step_ok" && r.msg.cmd.id === id)
  assert.equal(answers.length, 1)
  assert.deepEqual(answers[0].msg.value.events, [{ _tag: "event", name: "saved", data: milk }])
  assert.equal(rows.filter(r => r._tag === "applied" && r.sourceId === answers[0].id).length, 1)
  if (phase === "recover") assert.equal(yield* saveMilk(host.client()), 8)
  else {
    const actual = readFileSync(runs, "utf8").trim().split("\n")
    assert.deepEqual(actual, side === "before" ? ["stop", "recover", "recover"] : ["stop", "recover"])
    console.log(`Exit ${side} answer: first Save ran ${actual.length === 2 ? "once" : "twice"}, one note and event, next ID 8`)
  }
})).pipe(Effect.timeout("5 seconds")))
