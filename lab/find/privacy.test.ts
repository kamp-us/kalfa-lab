import assert from "node:assert/strict"
import test from "node:test"
import { challenge } from "./challenge.ts"
import { check } from "./check.ts"
import { observe, type Version } from "./observe.ts"
import { versions } from "./versions.ts"

const queries = ["cart", "login", "", "absent"]
const targets = [7, 8] as const
const checks = ["final", "sequence", "timed", "single", "progress", "reply"] as const

// Count per recording. One version can change a view for some queries and not others.
async function exercise(version: Version) {
  const failed = { final: 0, sequence: 0, timed: 0, single: 0, progress: 0, reply: 0 }
  for (const text of queries) for (const archive of targets) {
    const trial = { text, archive }
    const a = await observe(trial, version, false)
    const b = await observe(trial, version, true)
    const result = check(trial, a, b)
    assert.equal(result.kind, "scored")
    assert.deepEqual(check(trial, JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b))), result)
    for (const key of checks) if (!result[key]) failed[key]++
  }
  return failed
}

const clean = { final: 0, sequence: 0, timed: 0, single: 0, progress: 0, reply: 0 }
const predictions = {
  original: clean,
  repeat: clean,
  flash: { ...clean, sequence: 6, timed: 6, single: 6 },
  early: { ...clean, sequence: 4, timed: 6, single: 6 },
  stale: { ...clean, sequence: 8, timed: 8, single: 8 },
  wrongReply: { ...clean, reply: 6 },
  frozen: { ...clean, single: 8, progress: 8 },
  editorFlash: { ...clean, single: 8 },
}
for (const [name, version] of Object.entries(versions)) {
  test(name, async t => {
    const failed = await exercise(version)
    t.diagnostic(JSON.stringify(failed))
    assert.deepEqual(failed, predictions[name as keyof typeof predictions])
  })
}

for (const [name, deliver] of Object.entries(challenge)) {
  test(`independent: ${name}`, async t => {
    const failed = await exercise({ deliver })
    t.diagnostic(JSON.stringify(failed))
    if (name === "harmless") assert.deepEqual(failed, clean)
    // Verified after opening the independent case: only queries matching the archived note.
    else assert.deepEqual(failed, { ...clean, sequence: 4, timed: 4, single: 4 })
  })
}

test("cart search must not hide login before Archive even if every distinct list matches", async () => {
  const trial = { text: "cart", archive: 8 } as const
  const a = await observe(trial, versions.early, false)
  const b = await observe(trial, versions.early, true)
  const ids = (run: typeof a) => run.windows.map(w => w.end.rows.map(n => n.id))
  assert.deepEqual(ids(a), [[7, 8], [7], [7], [7], [7, 9]])
  assert.deepEqual(ids(b), [[7], [7], [7], [7], [7, 9]])
  assert.deepEqual(check(trial, a, b), {
    kind: "scored", final: true, sequence: true, timed: false, single: false, progress: true, reply: true,
  })
})

test("a missing repeat, a missing stage, a changed edit or a missing answer is inconclusive", async () => {
  const trial = { text: "cart", archive: 8 } as const
  const a = await observe(trial, versions.repeat, false)
  const b = await observe(trial, versions.repeat, true)
  const gap = structuredClone(b)
  gap.windows[0]!.deliveries.pop()
  for (const bad of [gap, { ...b, windows: b.windows.slice(1) }, { ...b, trial: { ...trial, archive: 7 } },
    { ...b, reply: undefined }]) {
    assert.equal(check(trial, a, bad).kind, "inconclusive")
  }
})
