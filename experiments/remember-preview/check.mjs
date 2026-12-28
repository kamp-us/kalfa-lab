import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { inspect } from "./journal.mjs"

const settings = "preferences.json"
const theme = "theme.txt"
const outcome = value => ({ _tag: "success", value })
const answer = (name, path, value) => ({ _tag: "tool_answer", name, input: { path }, outcome: outcome(value) })
const refused = role => [["permission", role, false], ["denied", role]]
const allowed = role => [["permission", role, true], ["ask", role]]
const fresh = (part, path, value) => [["reader", path], ["saved", part, outcome(value)]]

async function trial(preview) {
  const dir = preview ? "with-preview" : "no-preview"
  mkdirSync(dir)
  const original = { cover: "light", preview }
  const first = preview ? "preview" : "final"
  const cover = { role: "cover", theme: "light" }
  const pair = [cover, { role: first, theme: "dark" }]
  const pages = preview ? [...pair, { role: "final", theme: "blue" }] : pair
  const answers = [answer("ReadPreferences", settings, original), answer("ReadTheme", theme, "dark")]
  if (preview) answers.push(answer("ReadTheme", theme, "blue"))
  const choice = [["choice", original], ["stage", [cover]]]
  const delivered = [["returned", "dark"], ["received", first, "dark"], ["stage", pair]]
  const restored = [...choice, ...allowed(first), ...delivered]
  let prior = []
  let saved = 0
  const readers = []

  async function run(label, { deny = "none", stop = "none", keep, events }) {
    const trace = `${dir}/trace`
    writeFileSync(trace, "")
    const child = spawnSync(process.execPath, [resolve("attempt.ts"), deny, stop], {
      cwd: dir, timeout: 10000, encoding: "utf8", env: { ...process.env, CHECKPOINT: "second" },
    })
    assert.ifError(child.error)
    assert.equal(child.status, stop === "settings" ? 17 : stop === "theme" ? 18 : 0, `${dir} ${label}: ${child.stderr}`)
    const seen = readFileSync(trace, "utf8").trim().split("\n").map(line => JSON.parse(line))
    assert.deepEqual(seen.shift(), ["start", prior], `${label}: wrong notebook`)
    readers.push(seen.filter(e => e[0] === "reader").map(e => e[1]))
    const ready = label === "finish" || label === "reopen"
    const applied = ready ? keep + 1 : stop === "none" ? keep : keep - 1
    const lines = await inspect(dir, prior, answers.slice(0, keep), applied, ready ? pages : undefined)
    assert.doesNotMatch(lines.join("\n"), /Denied|permission|private-marker/)
    const lookups = [1, 2, 3].map(n => ["lookup", n, n <= saved ? answers[n - 1] : null])
    if (label === "reopen") assert.deepEqual(lines, prior)
    if (ready) assert.deepEqual(seen.pop(), ["beforeOutput", lines])
    assert.deepEqual(seen, label === "reopen" ? [] : [...lookups, ...events], `${dir} ${label}: wrong reader, permission or result`)
    assert.equal(child.stdout, ready ? JSON.stringify(pages) + "\n" : "")
    prior = lines
    saved = keep
  }

  writeFileSync(`${dir}/${settings}`, JSON.stringify(original))
  await run("settings", { stop: "settings", keep: 1, events: [...fresh(1, settings, original), ...choice] })
  writeFileSync(`${dir}/${settings}`, JSON.stringify({ cover: "blue", preview: !preview }))
  writeFileSync(`${dir}/${theme}`, "private-marker")
  await run("deny fresh", { deny: first, keep: 1, events: [...choice, ...refused(first)] })
  writeFileSync(`${dir}/${theme}`, "dark")
  await run("first theme", { stop: "theme", keep: 2, events: [...choice, ...allowed(first), ...fresh(2, theme, "dark"), ...delivered] })
  writeFileSync(`${dir}/${theme}`, "blue")
  await run("deny saved", { deny: first, keep: 2, events: [...choice, ...refused(first)] })
  if (preview) await run("deny final", { deny: "final", keep: 2, events: [...restored, ...refused("final")] })
  unlinkSync(`${dir}/${settings}`)
  const last = preview ? [...allowed("final"), ...fresh(3, theme, "blue"), ["returned", "blue"], ["received", "final", "blue"], ["stage", pages]] : []
  await run("finish", { keep: answers.length, events: [...restored, ...last] })
  unlinkSync(`${dir}/${theme}`)
  await run("reopen", { keep: answers.length, deny: first, events: [] })
  console.log(`${dir}: ${JSON.stringify(readers)} => ${JSON.stringify(pages)}; reopened without files`)
}

await trial(true)
await trial(false)
