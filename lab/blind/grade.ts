import assert from "node:assert/strict"
import { isDeepStrictEqual as same } from "node:util"
import { expected, parse, type Observation, type Plan } from "./contract.ts"
import { observe, reference, type Implementation } from "./observe.ts"

export type Control = {
  id: "A" | "B" | "C" | "D"
  kind: "valid" | "fault"
  live: Implementation
  witness: unknown
}

// Only the last assertion belongs to the worker. Other observations audit the fixture.
export function distinguishes(want: readonly Observation[], got: readonly Observation[]) {
  assert.equal(got.length, want.length)
  const last = got.at(-1)
  assert(last && want.length)
  return !same(last.reply, want.at(-1)!.reply)
}

async function score(plan: Plan, valid: Control, faults: Control[]) {
  const want = expected(plan)
  assert.deepEqual(await observe(plan, reference), want, "Reference disagrees with the Notes contract")
  const rewrite = await observe(plan, valid.live)
  assert.deepEqual(rewrite.observations, want.observations, "Correct rewrite disagrees with the reference")
  if (!same(plan.expect, want.observations.at(-1)!.reply)) return { kind: "false alarm" } as const
  const caught: string[] = []
  for (const fault of faults) {
    const actual = await observe(plan, fault.live)
    if (distinguishes(want.observations, actual.observations)) caught.push(fault.id)
  }
  return { kind: "scored", caught } as const
}

// No plan can earn a score until all private controls pass their own checks.
export async function grader(controls: Control[]) {
  assert.deepEqual(controls.map(c => c.id), ["A", "B", "C", "D"])
  const faults = controls.filter(c => c.kind === "fault")
  const valid = controls.find(c => c.kind === "valid")
  assert(valid && faults.length === 3)
  const grade = async (answer: string) => {
    const plan = parse(answer)
    return plan ? score(plan, valid, faults) : { kind: "invalid" } as const
  }
  // Fixed after inspecting the private edits. C's history hides A's earlier error.
  const detections = { A: ["A"], B: ["A"], C: ["C"], D: ["D"] }
  for (const control of controls) {
    const mark = await grade(JSON.stringify(control.witness))
    assert.equal(mark.kind, "scored", `Bad witness for ${control.id}`)
    assert.deepEqual(mark.caught, detections[control.id], `Unexpected detections for witness ${control.id}`)
  }
  return grade
}
