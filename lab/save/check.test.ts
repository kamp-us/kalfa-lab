import assert from "node:assert/strict"
import test from "node:test"
import { compare } from "../compare.ts"
import { Effect } from "effect"
import { observe, valid } from "./observe.ts"
import { expected, checks } from "./rules.ts"

// Concrete answer key independent of the model and both searches.
const milk = { id: 7, text: "milk" }
const bread = { id: 8, text: "bread" }
const trace = [
  { call: ["a", "milk"], outcome: "Success", reply: milk, active: [milk] },
  { call: ["b", "bread"], outcome: "Success", reply: bread, active: [milk, bread] },
  { call: ["a", "milk"], outcome: "Success", reply: milk, active: [milk, bread] },
] as const
const want = expected([trace[0].call, trace[1].call, trace[2].call])

test("a retry can return 7 when the latest note is 8", () => {
  assert.deepEqual(want, trace)
  assert.deepEqual(compare(want, trace, valid, checks), { kind: "scored", differences: [] })
})

test("a gap invalidates the entire recording before a check can take credit", () => {
  for (const bad of [null, [], trace.slice(1), [...trace, trace[0]],
    [trace[1], trace[0], trace[2]], [trace[0], trace[1], { ...trace[2], active: undefined }]]) {
    const verdict = compare(want, bad, valid, { broken: () => assert.fail("graded a gap") })
    assert.equal(verdict.kind, "inconclusive")
  }
})

test("the right payload on the wrong Effect channel is not usable evidence", async () => {
  const history = [trace[0].call, ["b", " "], trace[0].call] as const
  const rows = await observe(history, real => id => ({
    outputs: real(id).outputs,
    // Simulate a broken JavaScript client. Keep the actual state and every payload.
    operations: { save: input => Effect.flip(real(id).operations.save(input)) as never },
  }))
  assert.deepEqual(rows.map(row => row.reply), [milk, { _tag: "InvalidNote" }, milk])
  assert.deepEqual(rows.map(row => row.active), [[milk], [milk], [milk]])
  assert.deepEqual(rows.map(row => row.outcome), ["Failure", "Success", "Failure"])
  assert.deepEqual(rows.map(row => valid(row)), [false, false, false])
  assert.equal(compare(expected(history), rows, valid, checks).kind, "inconclusive")
})

test("a transient wrong list fails only the second reader check, even after recovery", () => {
  const bad = [trace[0], { ...trace[1], active: [milk] }, trace[2]]
  const verdict = compare(want, bad, valid, checks)
  assert.equal(verdict.kind, "scored")
  assert.deepEqual(verdict.differences.map(d => [d.step, d.check]), [[2, "reader"]])
})
