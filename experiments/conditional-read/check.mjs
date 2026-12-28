import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { inspect } from "./journal.mjs"

const path = "theme.txt"
const cover = { role: "cover", theme: "light" }
const preview = { role: "preview", theme: "dark" }
const dark = { role: "final", theme: "dark" }
const blue = { role: "final", theme: "blue" }
const outcome = value => ({ _tag: "success", value })
const answer = (mode, { role, theme }) => ({
  _tag: "tool_answer", name: mode === "named" && role === "preview" ? "PreviewTheme" : "ReadTheme",
  input: { path }, outcome: outcome(theme),
})
const change = (dir, theme) => writeFileSync(`${dir}/${path}`, theme)
const mismatch = "Tool input changed during creation"
const unused = "Saved Tool call missing during creation"

async function open(dir, mode, setting, seed, expected) {
  const { lines, answers } = seed
  const { received, stop, refused, reopen } = expected
  const trace = `${dir}/trace`
  writeFileSync(trace, "")
  const child = spawnSync(process.execPath, [resolve("attempt.ts"), mode, setting, stop ?? "none"], {
    cwd: dir, timeout: 10000, encoding: "utf8", env: { ...process.env, CHECKPOINT: "second" },
  })
  assert.ifError(child.error)
  assert.equal(child.status, stop ? 17 : 0, `${dir}: ${child.stderr}`)
  const events = readFileSync(trace, "utf8").trim().split("\n").map(line => JSON.parse(line))
  assert.deepEqual(events.shift(), ["start", mode, setting, lines], `${dir}: wrong starting journal or setting`)
  const work = []
  const kept = [...answers]
  if (!reopen) {
    for (const n of [1, 2, 3]) work.push(["lookup", n, answers[n - 1] ?? null])
    for (const [i, page] of received.entries()) {
      work.push(["ask", page.role])
      if (i >= answers.length) {
        work.push(["read", path], ["saved", i + 1, outcome(page.theme)])
        kept.push(answer(mode, page))
      }
      work.push(["received", page.role, page.theme], ["stage", received.slice(0, i + 1)])
    }
    if (refused === mismatch) work.push(["ask", setting === "on" ? "preview" : "final"])
    if (refused) work.push(["refused", refused])
  }
  const ready = !stop && !refused
  const applied = stop ? kept.length - 1 : kept.length + Number(ready)
  const after = await inspect(dir, lines, kept, applied, ready ? received : undefined)
  if (reopen) assert.deepEqual(after, lines)
  if (ready) work.push(["beforeOutput", after])
  assert.deepEqual(events, work, `${dir}: wrong recipient, work or refusal`)
  assert.equal(child.stdout, ready ? JSON.stringify(received) + "\n" : "")
  return { lines: after, answers: kept, delivered: events.filter(e => e[0] === "received").map(e => e.slice(1)) }
}

async function trial(mode, original, count) {
  const dir = `${mode}-${original}-${count}`
  mkdirSync(dir)
  const middle = original === "on" ? preview : dark
  change(dir, "light")
  let seed = await open(dir, mode, original, { lines: [], answers: [] }, { received: [cover], stop: "cover" })
  change(dir, "dark")
  seed = await open(dir, mode, original, seed, { received: [cover, middle], stop: middle.role })
  if (count === 3) {
    change(dir, "blue")
    seed = await open(dir, mode, original, seed, { received: [cover, preview, blue], stop: "final" })
  }
  const normal = original === "on" ? [cover, preview, blue] : [cover, dark]
  for (const setting of [original, original === "on" ? "off" : "on"]) {
    const copy = `${dir}/resume-${setting}`
    mkdirSync(copy)
    cpSync(`${dir}/book`, `${copy}/book`, { recursive: true })
    change(copy, "blue")
    // Keep the specific negative results executable, not a rule that any failure is fine.
    const changed = setting !== original
    const refused = !changed ? undefined : mode === "named" ? mismatch : count === 3 ? unused : undefined
    const received = !changed ? normal : refused === mismatch ? [cover] : setting === "on" ? [cover, preview, blue] : [cover, dark]
    let session = await open(copy, mode, setting, seed, { received, refused })
    const initial = JSON.stringify(session.delivered)
    if (refused) session = await open(copy, mode, original, session, { received: normal })
    unlinkSync(`${copy}/${path}`)
    await open(copy, mode, refused ? original : setting, session, { received: refused ? normal : received, reopen: true })
    console.log(`${dir} -> ${setting}: ${initial} ${refused ? `${refused}; restored` : "ready"}; reopened without file`)
  }
}

for (const mode of ["shared", "named"]) {
  await trial(mode, "on", 2)
  await trial(mode, "off", 2)
  await trial(mode, "on", 3)
}
