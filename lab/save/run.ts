import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { isDeepStrictEqual as same, parseArgs } from "node:util"
import { compare } from "../compare.ts"
import { searches, type History } from "./cases.ts"
import { expected, checks } from "./rules.ts"
import { observe, valid } from "./observe.ts"
import { controls } from "./controls.ts"
import { blind } from "./blind.ts"
import { prefixed, witnesses } from "./witnesses.ts"

const { values: { record, replay } } = parseArgs({ options: {
  record: { type: "string" }, replay: { type: "string" },
} })
assert(record === undefined || replay === undefined, "choose --record or --replay")
assert(record !== "" && replay !== "", "provide a file path")
if (replay) console.error("Replaying recorded observations only. No Save calls will run.")
const { equivalent: leakedId, ...unseen } = blind
const { original, ...known } = controls
const versions = { original, prefixed, ...known, ...unseen, leakedId }
type Name = keyof typeof versions
const names = Object.keys(versions) as Name[]
const evidence: Record<string, unknown> = replay ? JSON.parse(readFileSync(replay, "utf8")) : {}
const errors: string[] = []
const used = new Set<string>()

async function trial(group: string, name: Name, history: History) {
  const key = `${group}/${name}`
  assert(!used.has(key), `duplicate trial ${key}`)
  used.add(key)
  const want = expected(history)
  if (!replay) {
    try {
      const rows = await observe(history, versions[name])
      evidence[key] = rows.map((row, index) => ({ trial: key, step: index + 1, row }))
    }
    catch (error) { console.error(key, error); evidence[key] = null }
  }
  // Equal calls can belong to different versions, or repeat on either side of a restart.
  // Check the labels here so the rules still see only calls, replies and reader lists.
  const recording = evidence[key]
  const rows = Array.isArray(recording) ? recording.map((entry, index) =>
    entry?.trial === key && entry.step === index + 1 ? entry.row : undefined,
  ) : undefined
  const verdict = compare(want, rows, valid, checks)
  if (verdict.kind === "inconclusive") {
    errors.push(`${key}: inconclusive: ${verdict.reason}`)
    return
  }
  if (verdict.differences.length && (name === "original" || name === "prefixed")) {
    errors.push(`${key}: unexpected difference ${JSON.stringify(verdict.differences[0])}`)
  }
  return verdict.differences
}

// Require the intended observation, not just any failure on a broken version.
const required: Partial<Record<Name, keyof typeof checks>> = {
  switched: "reader", splitCache: "reply", dedupText: "reader", wrongReply: "reply", leakedId: "reply",
}
const caught = new Set<Name>()
for (const [strategy, histories] of Object.entries(searches)) {
  assert.equal(histories.length, 4, "round 1 budget changed")
  console.log(`\n${strategy}: 4 histories, 12 Save calls per version. Each row lists failed checks.`)
  const hits = new Set<Name>()
  let complete = true
  for (const name of names) {
    const detected = new Set<string>()
    let gap = false
    for (const [i, history] of histories.entries()) {
      const differences = await trial(`${strategy}/${i + 1}`, name, history)
      if (!differences) { gap = true; complete = false; continue }
      for (const { check } of differences) detected.add(check)
    }
    if (!gap && detected.size) {
      hits.add(name)
      const check = required[name]
      if (check && detected.has(check)) caught.add(name)
    }
    console.log(name.padEnd(15), gap ? "inconclusive" : [...detected].join(" ") || "no difference")
  }
  const score = (group: object) =>
    `${[...hits].filter(n => Object.hasOwn(group, n)).length}/${Object.keys(group).length}`
  if (complete) console.log(`Caught: ${score(known)} known, ${score(unseen)} unseen.`,
    `Differences on valid versions: ${score({ original, prefixed })}.`)
}

// A strategy can lose. The harness must still demonstrate each planted fault.
for (const fault of Object.keys(required) as Name[]) {
  if (!caught.has(fault)) errors.push(`No witness for ${fault}`)
}
console.log("\nOutside the score: three regression cases for distinct request IDs.")
for (const fault of Object.keys(witnesses) as (keyof typeof witnesses)[]) {
  for (const name of ["original", "prefixed", fault] as const) {
    const diffs = await trial(`regression/${fault}`, name, witnesses[fault])
    if (name !== fault) continue
    const wrong = diffs?.find(d => d.step === 2 && d.check === "reader")
    const firstOnly = expected(witnesses[fault])[0]!.active
    if (!wrong || !valid(wrong.actual) || !same(wrong.actual.active, firstOnly)) {
      errors.push(`Did not detect a missing second note for ${fault}`)
    }
    else console.log(fault, JSON.stringify(wrong.actual))
  }
}
if (replay) {
  for (const key of Object.keys(evidence)) {
    if (!used.has(key)) errors.push(`unexpected recording: ${key}`)
  }
}
if (record) writeFileSync(record, JSON.stringify(evidence, null, 2) + "\n", { flag: "wx" })
if (errors.length) {
  console.error(errors.join("\n"))
  process.exitCode = 1
}
