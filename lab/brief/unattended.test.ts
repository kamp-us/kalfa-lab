import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import test from "node:test"
import type { Job, Line, Run } from "./unattended.ts"

const one: Line = { job: "one", book: "@mine", policy: "check" }
const two: Line = { job: "two", book: "@mine", policy: "ask" }
const today: Run = { lines: [one, two], answers: { two: "yes" }, offer: "rebuilt", change: "updated" }
const tomorrow: Run = { ...today, answers: null, change: "empty" }
const reversed = [two, one]

// Expected observations are supplied by the caller, not computed from a policy or schema.
const ask = (job: Job) => ["ask", job, "@mine"]
const skipped = (job: Job, why: "needs answer" | "declined" | "mismatch") => ["decision", job, why]
function ran(job: Job, later: 9 | "empty" | "refused" | "repaired" | "pair", first: boolean, mode = "checked") {
  const cart = { id: 7, text: "cart.ts" }, next = { id: 9, text: "cart.ts" }
  const firstReply = { change: "initial", path: "cart.ts", ids: [7] }
  const firstAnswer = later === "repaired"
    ? ["initial", { _tag: "declined", reply: { _tag: "Unavailable" } }]
    : ["initial", [{ _tag: "event", name: "reported", data: firstReply }]]
  const events: unknown[] = [["decision", job, mode]]
  if (first) events.push(["setup", "@mine"])
  events.push(["setup", job])
  if (later === "repaired") {
    events.push(["read", [cart, { id: 8.25, text: "login.ts" }]], ["refused", job, "initial"])
  } else {
    events.push(["read", [cart]], ["deliver", job, [cart]], ["reply", job, firstReply])
  }
  events.push(["applied", job, [firstAnswer]])
  if (later === "refused") return [...events,
    ["read", [next, { id: 8.25, text: "login.ts" }]], ["refused", job, "later"],
    ["applied", job, [firstAnswer, ["later", { _tag: "declined", reply: { _tag: "Unavailable" } }]]],
  ]
  const rows = later === "empty" ? [] : [next]
  if (later === "pair") rows.push({ id: 8, text: "login.ts" })
  const reply = { change: "later", path: "cart.ts", ids: later === "empty" ? [] : [9] }
  return [...events, ["read", rows], ["deliver", job, rows], ["reply", job, reply],
    ["applied", job, [firstAnswer, ["later", [{ _tag: "event", name: "reported", data: reply }]]]],
  ]
}

function replay(run: Run, status: 0 | 1, outcomes: [string, string], ...expected: unknown[]) {
  const child = spawnSync(process.execPath, [fileURLToPath(new URL("./unattended.ts", import.meta.url))], {
    input: JSON.stringify(run), encoding: "utf8", timeout: 10000,
  })
  assert.ifError(child.error)
  assert.equal(child.status, status, child.stderr)
  assert.deepEqual(JSON.parse(child.stdout), { outcomes, trace: expected })
}

test("a one-time yes is absent on the next run; skipping is different from reporting no matches", () => {
  replay(today, 0, ["one: complete", "two: complete"],
    ...ran("one", 9, true), ask("two"), ...ran("two", 9, false))
  replay({ ...today, answers: null }, 1, ["one: complete", "two: needs answer"],
    ...ran("one", 9, true), skipped("two", "needs answer"))
  replay(tomorrow, 1, ["one: complete", "two: needs answer"],
    ...ran("one", "empty", true), skipped("two", "needs answer"))
  replay({ ...tomorrow, lines: reversed }, 1, ["two: needs answer", "one: complete"],
    skipped("two", "needs answer"), ...ran("one", "empty", true))
})

test("move or remove the instruction without renaming either job", () => {
  const askOne: Line = { ...one, policy: "ask" }, checkTwo: Line = { ...two, policy: "check" }
  replay({ ...tomorrow, lines: [askOne, checkTwo] }, 1, ["one: needs answer", "two: complete"],
    skipped("one", "needs answer"), ...ran("two", "empty", true))
  replay({ ...tomorrow, lines: [askOne, two] }, 1, ["one: needs answer", "two: needs answer"],
    skipped("one", "needs answer"), skipped("two", "needs answer"))
  replay({ ...tomorrow, lines: [askOne, two], answers: { one: "yes", two: "no" } },
    1, ["one: complete", "two: declined"], ask("one"), ...ran("one", "empty", true), ask("two"), skipped("two", "declined"))
  replay({ ...tomorrow, lines: [askOne, two], answers: { one: "yes" } },
    1, ["one: complete", "two: needs answer"], ask("one"), ...ran("one", "empty", true), ask("two"), skipped("two", "needs answer"))
  replay({ ...tomorrow, lines: [two, askOne], answers: { one: "yes", two: "no" } },
    1, ["two: declined", "one: complete"], ask("two"), skipped("two", "declined"), ask("one"), ...ran("one", "empty", true))
  replay({ ...tomorrow, lines: [one, checkTwo] }, 0, ["one: complete", "two: complete"],
    ...ran("one", "empty", true), ...ran("two", "empty", false))
})

test("the instruction survives, not yesterday's verdict about @mine", () => {
  replay({ ...tomorrow, offer: "mismatch" }, 1, ["one: mismatch", "two: mismatch"],
    skipped("one", "mismatch"), skipped("two", "mismatch"))
  replay({ ...today, offer: "mismatch" }, 1, ["one: mismatch", "two: mismatch"],
    skipped("one", "mismatch"), skipped("two", "mismatch"))
  replay({ ...tomorrow, offer: "integer" }, 0, ["one: complete", "two: complete"],
    ...ran("one", "empty", true, "ready"), ...ran("two", "empty", false, "ready"))
  replay({ ...tomorrow, lines: reversed, offer: "quarter", change: "fraction" },
    1, ["two: needs answer", "one: review refused"], skipped("two", "needs answer"), ...ran("one", "refused", true))
  replay({ ...today, offer: "quarter", change: "fraction" },
    1, ["one: review refused", "two: review refused"], ...ran("one", "refused", true), ask("two"), ...ran("two", "refused", false))
  replay({ ...today, offer: "quarter", change: "one bad list" },
    1, ["one: review refused", "two: complete"], ...ran("one", "refused", true), ask("two"), ...ran("two", "pair", false))
  replay({ ...today, lines: reversed, offer: "quarter", change: "one bad list" },
    1, ["two: complete", "one: review refused"], ask("two"), ...ran("two", "pair", true), ...ran("one", "refused", false))
  replay({ ...today, offer: "quarter", change: "repaired" },
    1, ["one: review refused", "two: review refused"], ...ran("one", "repaired", true), ask("two"), ...ran("two", "repaired", false))
})
