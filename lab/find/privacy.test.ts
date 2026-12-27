import assert from "node:assert/strict"
import test from "node:test"
import { challenge } from "./challenge.ts"
import { check } from "./check.ts"
import { observe, type Version } from "./observe.ts"
import { versions } from "./versions.ts"

// Allocate a fresh pair before either notebook runs. Scoring doesn't need the version name.
const pair = (text: string, archive: 7 | 8) => ({ pair: crypto.randomUUID(), text, archive })
const queries = ["cart", "login", "", "absent"]
const targets = [7, 8] as const
const checks = ["final", "sequence", "timed", "single", "progress", "reply"] as const

// Count per recording. One version can change a view for some queries and not others.
async function exercise(version: Version) {
  const failed = { final: 0, sequence: 0, timed: 0, single: 0, progress: 0, reply: 0 }
  for (const text of queries) for (const archive of targets) {
    const trial = pair(text, archive)
    const a = await observe(trial, version, false)
    const b = await observe(trial, version, true)
    const result = check(trial, a, b)
    assert.equal(result.kind, "scored")
    assert.deepEqual(check(trial, JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b))), result)
    if (version.deliver === challenge.fault) {
      // A different mistake can affect four cases too. Check which note came back.
      const restored = text === "" || (archive === 7 ? text === "cart" : text === "login")
      const released = b.windows.find(w => w.call === "released")!
      assert.equal(!result.timed, restored, `query ${JSON.stringify(text)}, Archive ${archive}`)
      if (restored) assert.deepEqual(released.deliveries.map(d => d.rows), [b.start, released.end.rows])
    }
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
  const trial = pair("cart", 8)
  const a = await observe(trial, versions.early, false)
  const b = await observe(trial, versions.early, true)
  const ids = (run: typeof a) => run.windows.map(w => w.end.rows.map(n => n.id))
  assert.deepEqual(ids(a), [[7, 8], [7], [7], [7], [7, 9]])
  assert.deepEqual(ids(b), [[7], [7], [7], [7], [7, 9]])
  assert.deepEqual(check(trial, a, b), {
    kind: "scored", final: true, sequence: true, timed: false, single: false, progress: true, reply: true,
  })
})

test("a window from the other notebook cannot erase an early disappearance", async () => {
  const trial = pair("cart", 8)
  const a = await observe(trial, versions.early, false)
  const b = await observe(trial, versions.early, true)
  const other = await observe(pair("cart", 8), versions.original, true)
  for (const source of [a, other]) {
    const bad = structuredClone(b)
    bad.windows[0] = source.windows[0]!
    assert.equal(check(trial, a, bad).kind, "inconclusive")
    assert.equal(check(trial, a, JSON.parse(JSON.stringify(bad))).kind, "inconclusive")
  }
  // After Archive the values and sequence numbers agree, but the source is wrong.
  b.windows[1]!.deliveries = a.windows[1]!.deliveries
  assert.equal(check(trial, a, b).kind, "inconclusive")
})

test("editing a recorded delivery cannot rewrite the receiver's snapshot", async () => {
  const trial = pair("cart", 8)
  const a = await observe(trial, versions.early, false)
  const b = await observe(trial, versions.early, true)
  const held = b.windows[0]!
  held.deliveries[0]!.rows = b.start
  assert.equal(check(trial, a, b).kind, "inconclusive")
  assert.deepEqual(held.end.rows.map(n => n.id), [7])
})

test("editing a recording cannot change the requested Archive", async () => {
  const trial = pair("cart", 8)
  const a = await observe(trial, versions.original, false)
  const b = await observe(trial, versions.original, true)
  assert(Reflect.set(b.trial, "archive", 7))
  assert.equal(check(trial, a, b).kind, "inconclusive")
  assert.equal(trial.archive, 8)
  assert.equal(a.trial.archive, 8)
})

test("equal values can hide a private reply forwarded to the reader", async () => {
  for (const version of [versions.original, versions.early]) {
    const trial = pair("", 8)
    let forwarded = 0
    const a = await observe(trial, version, false)
    const b = await observe(trial, { deliver(stage, active, reply) {
      const rows = version.deliver(stage, active, reply)
      // Count this planted route before the simulated receiver copies the lists.
      if (reply) forwarded += rows.filter(list => list === reply).length
      return rows
    } }, true)
    assert.equal(forwarded, version === versions.early ? 1 : 0)
    assert.deepEqual(check(trial, a, b), {
      kind: "scored", final: true, sequence: true, timed: true, single: true, progress: true, reply: true,
    })
  }
})

test("a missing repeat, a missing stage, a changed edit or a missing answer is inconclusive", async () => {
  const trial = pair("cart", 8)
  const a = await observe(trial, versions.repeat, false)
  const b = await observe(trial, versions.repeat, true)
  const gap = structuredClone(b)
  gap.windows[0]!.deliveries.pop()
  for (const bad of [gap, { ...b, windows: b.windows.slice(1) }, { ...b, trial: { ...trial, archive: 7 } },
    { ...b, reply: undefined }]) {
    assert.equal(check(trial, a, bad).kind, "inconclusive")
  }
})
