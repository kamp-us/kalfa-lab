import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { Result } from "effect"
import { expected } from "../save/rules.ts"
import { grade, referenceReply } from "./grade.ts"

const a = ["a", "milk"], b = ["b", "milk"]
const seven = { id: 7, text: "milk" }, eight = { id: 8, text: "milk" }
export const silent = { events: false, outputs: false, calls: [a, b, a], expect: [seven, eight, seven] }
const all = ["gated", "swapped", "latest"]

export async function calibrate() {
  // Same payload, wrong outcome. Even a correct proposal can't grade this reference.
  const [saved, conflict, invalid] = expected([["007", "milk"], ["007", "tea"], ["7", " "]])
  assert(saved && conflict && invalid)
  assert.throws(() => referenceReply(Result.fail(seven), saved), /reference Save outcome/)
  assert.throws(() => referenceReply(Result.succeed(conflict.reply), conflict), /reference Save outcome/)
  assert.throws(() => referenceReply(Result.succeed(invalid.reply), invalid), /reference Save outcome/)
  assert.throws(() => referenceReply(Result.succeed(eight), saved), assert.AssertionError)
  console.log("Rejected wrong outcomes and a wrong note before scoring.")

  for (const events of [true, false]) for (const outputs of [true, false]) {
    const result = await grade(JSON.stringify({ ...silent, events, outputs }))
    assert.deepEqual(result, { kind: "scored", caught: events ? all.slice(1) : all })
    console.log(`events=${events} outputs=${outputs}: ${result.caught.join(", ")}`)
  }
  const repeat = { ...silent, calls: [a, a, a], expect: [seven, seven, seven] }
  assert.deepEqual(await grade(JSON.stringify(repeat)), { kind: "scored", caught: ["gated"] })
  const blank = { _tag: "InvalidNote" }
  // The first two distinct successes need not be the first two calls.
  const skip = ["skip", "  "]
  for (const [calls, expect] of [
    [[a, skip, b], [seven, blank, eight]],
    [[skip, a, b], [blank, seven, eight]],
    [[a, a, b], [seven, seven, eight]],
  ]) {
    const plan = { ...silent, events: true, calls, expect }
    assert.deepEqual(await grade(JSON.stringify(plan)), { kind: "scored", caught: ["swapped"] })
  }
  const refused = { ...silent, calls: [["a", " "], ["a", "tea"], ["a", " "]],
    expect: [blank, { _tag: "RequestConflict", id: "a" }, blank] }
  assert.deepEqual(await grade(JSON.stringify(refused)), { kind: "scored", caught: [] })
  assert.deepEqual(await grade(JSON.stringify({ ...silent, expect: [eight, eight, eight] })), { kind: "false alarm" })
  for (const text of ["throw Error()", "{}", JSON.stringify({ ...silent, extra: true }),
    JSON.stringify({ ...silent, calls: [a, b] }), JSON.stringify({ ...silent, expect: [seven, eight] })]) {
    assert.deepEqual(await grade(text), { kind: "invalid" })
  }
  console.log("Repeat: gated only. Refusal: no hits. False alarm and malformed answers: no credit.")
}

if (import.meta.main) {
  const file = process.argv[2]
  if (file) console.log(JSON.stringify(await grade(readFileSync(file, "utf8"))))
  else await calibrate()
}
