import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { inspect } from "./journal.mjs"

const path = "theme.txt"
const roles = ["preview", "final"]
const answer = value => ({
  _tag: "tool_answer", name: "ReadTheme", input: { path },
  outcome: value === "missing"
    ? { _tag: "failure", value: { _tag: "NoTheme", path } }
    : { _tag: "success", value },
})

async function trial(first, second) {
  const dir = `${first}-${second}`
  mkdirSync(dir)
  const values = [first, second]
  const answers = values.map(answer)
  const pages = roles.map((role, i) => ({ role, theme: values[i] === "missing" ? `${role} default` : values[i] }))
  const write = value => writeFileSync(`${dir}/${path}`, value === "missing" ? "private-marker" : value)
  const granted = (position, fresh) => {
    const i = position - 1
    const { role, theme } = pages[i]
    return [
      ["begin", role, pages.slice(0, i)], ["permission", path, position, true], ["invoke", path],
      ...(fresh ? [["reader", path], ["saved", position, answers[i].outcome]] : []),
      ...(values[i] === "missing" ? [["failure", true, path], ["caught", role, true, path]] : [["success", theme]]),
      ["used", role, theme], ["stage", pages.slice(0, position)],
    ]
  }
  const refused = position => [
    ["begin", roles[position - 1], pages.slice(0, position - 1)],
    ["permission", path, position, false], ["denied", path],
  ]
  let prior = []
  let saved = 0
  const reads = []
  async function run(label, { deny = 0, stop = "none", keep, work }) {
    const trace = `${dir}/trace`
    writeFileSync(trace, "")
    const child = spawnSync(process.execPath, [resolve("attempt.ts"), String(deny), stop], {
      cwd: dir, timeout: 10000, encoding: "utf8", env: { ...process.env, CHECKPOINT: "second" },
    })
    assert.ifError(child.error)
    assert.equal(child.status, stop === "none" ? 0 : 17, `${dir} ${label}: ${child.stderr}`)
    const events = readFileSync(trace, "utf8").trim().split("\n").map(line => JSON.parse(line))
    assert.deepEqual(events.shift(), ["start", prior])
    reads.push(events.filter(e => e[0] === "reader").length)
    const ready = label === "finish" || label === "reopen"
    const applied = ready ? 3 : stop === "none" ? keep : keep - 1
    const lines = await inspect(dir, prior, answers.slice(0, keep), applied, ready ? pages : undefined)
    assert.doesNotMatch(lines.join("\n"), /private-marker|ReadDenied|permission/)
    const lookups = [1, 2, 3].map(n => ["lookup", n, n <= saved ? answers[n - 1] : null])
    if (ready) assert.deepEqual(events.pop(), ["beforeOutput", lines])
    if (label === "reopen") assert.deepEqual(lines, prior)
    assert.deepEqual(events, label === "reopen" ? [] : [...lookups, ...work], `${dir} ${label}: wrong call or result`)
    assert.equal(child.stdout, ready ? JSON.stringify(pages) + "\n" : "")
    prior = lines
    saved = keep
  }

  await run("missing file", { deny: 1, keep: 0, work: refused(1) })
  write(first)
  await run("save preview", { stop: "preview", keep: 1, work: granted(1, true) })
  write(second)
  await run("deny fresh final", { deny: 2, keep: 1, work: [...granted(1, false), ...refused(2)] })
  await run("save final", { stop: "final", keep: 2, work: [...granted(1, false), ...granted(2, true)] })
  unlinkSync(`${dir}/${path}`)
  await run("deny saved preview", { deny: 1, keep: 2, work: refused(1) })
  await run("deny saved final", { deny: 2, keep: 2, work: [...granted(1, false), ...refused(2)] })
  await run("finish", { keep: 2, work: [...granted(1, false), ...granted(2, false)] })
  await run("reopen", { deny: 1, keep: 2, work: [] })
  assert.deepEqual(reads, [0, 1, 0, 1, 0, 0, 0, 0])
  console.log(`${dir}: reads ${reads.join(",")}; reopened ${JSON.stringify(pages)}`)
}

await trial("dark", "missing")
await trial("missing", "light")
await trial("dark", "dark")
