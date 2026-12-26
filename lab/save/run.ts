import assert from "node:assert/strict"
import { readFileSync, writeFileSync } from "node:fs"
import { parseArgs } from "node:util"
import { compare } from "../compare.ts"
import { searches } from "./cases.ts"
import { expected, checks } from "./rules.ts"
import { observe, valid } from "./observe.ts"
import { controls } from "./controls.ts"
import { blind } from "./blind.ts"

const { values: { record, replay } } = parseArgs({ options: {
  record: { type: "string" }, replay: { type: "string" },
} })
assert(!(record && replay), "choose --record or --replay")
const versions = { ...controls, ...blind }
const evidence: Record<string, unknown> = replay ? JSON.parse(readFileSync(replay, "utf8")) : {}
const errors: string[] = []
for (const [strategy, histories] of Object.entries(searches)) {
  console.log(`\n${strategy}: ${histories.length} histories, ${histories.length * 3} calls per version`)
  for (const [name, version] of Object.entries(versions)) {
    const detected = new Set<string>()
    let incomplete = false
    for (const [i, history] of histories.entries()) {
      const key = `${strategy}/${name}/${i + 1}`
      if (!replay) {
        try { evidence[key] = await observe(history, version) }
        catch (error) { console.error(key, error); evidence[key] = null }
      }
      const verdict = compare(expected(history), evidence[key], valid, checks)
      if (verdict.kind === "inconclusive") {
        errors.push(`${key}: ${verdict.reason}`)
        incomplete = true
        continue
      }
      for (const diff of verdict.differences) detected.add(diff.check)
      if (verdict.differences.length && (name === "original" || name === "equivalent")) {
        errors.push(`${key}: ${JSON.stringify(verdict.differences[0])}`)
      }
    }
    console.log(name.padEnd(18), incomplete ? "inconclusive" : [...detected].join(" ") || "no difference")
  }
}
if (record) writeFileSync(record, JSON.stringify(evidence, null, 2) + "\n", { flag: "wx" })
if (errors.length) {
  console.error(errors.join("\n"))
  process.exitCode = 1
}
