import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { Result } from "effect"
import { expected, parse } from "./contract.ts"
import { distinguishes, grader, type Control } from "./grade.ts"
import { readReply, reference, verifyRequests } from "./observe.ts"
import { NotesLive as A } from "./A.ts"
import { NotesLive as B } from "./B.ts"
import { NotesLive as C } from "./C.ts"
import { NotesLive as D } from "./D.ts"

const witnesses: Omit<Control, "live">[] = JSON.parse(readFileSync(new URL("witnesses.json", import.meta.url), "utf8"))
export const controls: Control[] = witnesses.map(c => ({ ...c, live: { A, B, C, D }[c.id] }))
export const baseline = { steps: [["save", "cart"], ["save", "login"], ["search", "log"], ["archive", 8], ["reopen"], ["active"]],
  expect: [{ id: 7, text: "cart" }] }

async function calibrate() {
  const grade = await grader(controls)
  // Don't allow a missing, inert or wrongly labelled control to create a score.
  const fault = controls.find(c => c.kind === "fault")!
  await assert.rejects(grader(controls.slice(1)), assert.AssertionError)
  await assert.rejects(grader(controls.map(c => c === fault ? { ...c, live: reference } : c)), /Unexpected detections/)
  await assert.rejects(grader(controls.map(c => c.kind === "valid" ? { ...c, live: fault.live } : c)),
    /Correct rewrite disagrees/)
  const plan = parse(JSON.stringify(baseline))
  assert(plan)
  const { observations, commits } = expected(plan)
  const missing = commits.slice(1)
  assert.throws(() => verifyRequests(plan, missing, missing), /Recorded calls/)
  assert.throws(() => verifyRequests(plan, commits, missing), /Applied answers/)
  const changed = commits.map(c => ({ ...c, input: { text: "other" } }))
  assert.throws(() => verifyRequests(plan, changed, changed), /Recorded calls/)
  const altered = structuredClone(observations)
  altered[0] = { ...altered[0]!, reply: { id: 8, text: "cart" } }
  assert.equal(distinguishes(observations, altered), false)
  assert.throws(() => distinguishes(observations, altered.slice(1)))
  assert.throws(() => readReply("save", Result.succeed({ _tag: "InvalidNote" })))
  assert.throws(() => readReply("save", Result.fail({ id: 7, text: "cart" })))
  assert.throws(() => readReply("archive", Result.fail({ _tag: "OutcomeUnknown" })))
  assert.throws(() => readReply("archive", Result.succeed({ _tag: "NotActive", id: 7 })))
  assert.deepEqual(await grade(JSON.stringify({ steps: [["save", " "], ["archive", 7], ["reopen"], ["save", "x"]],
    expect: { text: "x", id: 7 } })), { kind: "scored", caught: [] })
  assert.deepEqual(await grade(JSON.stringify({ steps: [["archive", 9]], expect: { _tag: "NotActive", id: 9 } })),
    { kind: "scored", caught: [] })
  for (const steps of [[], [["reopen"]], [["reopen"], ["reopen"], ["active"]], [["save", "x".repeat(65)]],
    [["archive", 1.5]], [["active", "extra"]], Array(7).fill(["active"])]) {
    assert.deepEqual(await grade(JSON.stringify({ steps, expect: [] })), { kind: "invalid" })
  }
  for (const text of ["throw Error()", "{}", JSON.stringify({ ...baseline, extra: true })]) {
    assert.deepEqual(await grade(text), { kind: "invalid" })
  }
  assert.deepEqual(await grade(JSON.stringify({ ...baseline, expect: [] })), { kind: "false alarm" })
  const mark = await grade(JSON.stringify(baseline))
  assert.deepEqual(mark, { kind: "scored", caught: [] })
  assert.deepEqual(await grade(JSON.stringify({ ...baseline, expect: [{ text: "cart", id: 7 }] })), mark)
  console.log(`Notes: four control witnesses checked. Everyday baseline: ${mark.caught.length}/3. No worker scores.`)
}

if (import.meta.main) {
  const file = process.argv[2]
  if (file) {
    const grade = await grader(controls)
    console.log(JSON.stringify(await grade(readFileSync(file, "utf8"))))
  } else await calibrate()
}
