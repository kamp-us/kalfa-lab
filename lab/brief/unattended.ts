import { readFileSync } from "node:fs"
import { Program } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { memoryJournal } from "@kampus/tea/mem"
import { Effect, Schema } from "effect"
import { Brief, Rows, Unavailable, using } from "./Brief.ts"

// A test fixture for two already resolved jobs. Only the instructions are reused.
export type Job = "one" | "two"
export type Line = { job: Job, book: "@mine", policy: "ask" | "check" }
export type Run = {
  lines: readonly Line[]
  answers: Partial<Record<Job, "yes" | "no">> | null
  offer: "rebuilt" | "quarter" | "mismatch" | "integer"
  change: "empty" | "fraction" | "updated" | "repaired" | "one bad list"
}
const run: Run = JSON.parse(readFileSync(0, "utf8"))
const ids = {
  rebuilt: Schema.Number.check(Schema.isGreaterThan(0), Schema.isInt()),
  quarter: Schema.Number.check(Schema.makeFilter(n => Number.isSafeInteger(n) || n === 8.25)),
  mismatch: Schema.Number,
  integer: Schema.Int,
}
const Mine = Program.make("Mine", {
  args: {}, operations: {}, events: {},
  outputs: { active: Schema.Array(Schema.Struct({ id: ids[run.offer], text: Schema.String })) },
})
const outcomes: string[] = []
const trace: unknown[] = []
const record = (...entry: unknown[]) => { trace.push(structuredClone(entry)) }

function decide(line: Line) {
  const id = Mine.outputs.active.value.fields.id
  const required = Rows.value.fields.id
  // Same limited evidence as choice.test.ts. Recognized IDs need no question.
  if (required.ast.checks?.every(c => id.ast.checks?.includes(c))) return "ready"
  if (Schema.is(id)(8.5) && !Schema.is(required)(8.5)) return "mismatch"
  if (line.policy === "check") return "checked"
  if (!run.answers) return "needs answer"
  record("ask", line.job, line.book)
  const answer = run.answers[line.job]
  return answer === "yes" ? "checked" : answer === "no" ? "declined" : "needs answer"
}

const store = () => memoryJournal({ fenced: true })
await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  let rows = [{ id: 7, text: "cart.ts" }]
  const start = open(Mine, Mine.implement(() => {
    record("setup", "@mine")
    return Effect.succeed({ operations: {}, outputs: {
      active: Effect.sync(() => { record("read", rows); return rows }),
    } })
  }), store())
  let mine: Program.Client<typeof Mine> | undefined
  for (const line of run.lines) {
    const decision = decide(line)
    const { job } = line
    record("decision", job, decision)
    if (decision !== "ready" && decision !== "checked") {
      outcomes.push(`${job}: ${decision}`)
      process.exitCode = 1
      continue
    }
    mine ??= (yield* start).client()
    const active = Effect.flatMap(mine.outputs.active, list => {
      if (decision === "checked" && !Schema.is(Rows)(list)) return Effect.fail(new Unavailable())
      record("deliver", job, list)
      return Effect.succeed(list)
    })
    const journal = store()
    const brief = yield* open(Brief, env => {
      record("setup", job)
      return using(active)(env)
    }, journal)
    // Reset the fixture for each job. One history gives only `one` an invalid list.
    rows = [{ id: 7, text: "cart.ts" }]
    if (run.change === "repaired") rows.push({ id: 8.25, text: "login.ts" })
    let complete = true
    for (const change of ["initial", "later"]) {
      if (change === "later") {
        rows = run.change === "empty" ? [] : [{ id: 9, text: "cart.ts" }]
        if (run.change === "fraction" || run.change === "one bad list") {
          const id = run.change === "one bad list" && job === "two" ? 8 : 8.25
          rows.push({ id, text: "login.ts" })
        }
      }
      const reply = yield* Effect.result(brief.client(change).operations.review({ change, path: "cart.ts" }))
      if (reply._tag === "Success") record("reply", job, reply.success)
      else if (reply.failure instanceof Unavailable) {
        record("refused", job, change)
        complete = false
        process.exitCode = 1
      } else return yield* Effect.die(reply.failure)
      const log = yield* Effect.promise(() => journal.read('["Brief","log"]', 0))
      if (log._tag !== "read") throw new Error("missing Brief history")
      const records = log.entries.map(e => JSON.parse(e.record).record)
      const applied = records.filter(r => r._tag === "applied").map(r => r.sourceId)
      const messages = records.filter(r => r._tag === "message")
      if (JSON.stringify(applied) !== JSON.stringify(messages.map(r => r.id))) throw new Error("not all applied")
      const answers = messages.filter(r => r.msg._tag === "step_ok" || r.msg._tag === "step_err")
      record("applied", job, answers.map(({ msg }) => [msg.cmd.id, msg.value?.events ?? msg.error]))
    }
    outcomes.push(`${job}: ${complete ? "complete" : "review refused"}`)
  }
})))
console.log(JSON.stringify({ outcomes, trace }))
