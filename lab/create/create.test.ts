import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import { fileJournal } from "@kampus/tea/node"
import { begin, retry } from "./request.ts"
import type { routes } from "./routes.ts"

const imported = [{ id: 7, text: "cart" }, { id: 8, text: "login" }]
const milk = { id: 9, text: "milk" }
function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "create-"))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, "caller"))
  mkdirSync(join(root, "books"))
  writeFileSync(join(root, "notes.md"), "cart\nlogin")
  writeFileSync(join(root, "policy.md"), "allow")
  writeFileSync(join(root, "deliveries"), "")
  return root
}

// Read every notebook from the outside, including one whose reply never arrived.
async function inspect(root: string) {
  const books = join(root, "books")
  const ids = new Map<string, string>()
  const saves: string[] = []
  for (const name of readdirSync(books)) {
    const journal = fileJournal(join(books, name), { fenced: true })
    const log = await journal.read('["Notes","log"]', 0)
    assert.equal(log._tag, "read")
    const rows = log.entries.map(line => JSON.parse(line.record).record)
    const births = rows.filter(r => r._tag === "birth")
    assert.equal(births.length, 1)
    const id = births[0].state.notebook
    assert.equal(typeof id, "string")
    assert(id.length > 0)
    ids.set(name, id)
    const messages = rows.filter(r => r._tag === "message")
    const creation = messages.filter(r => r.msg._tag === "init_ok")
    assert.equal(creation.length, 1)
    assert.deepEqual(creation[0].msg.cells['["notes"]'], imported)
    const messageIds = messages.map(message => message.id)
    assert(messageIds.every(id => typeof id === "string" && id.length > 0))
    assert.equal(new Set(messageIds).size, messageIds.length)
    assert.deepEqual(rows.filter(r => r._tag === "applied").map(r => r.sourceId), messageIds)
    const calls = messages.filter(r => r.msg._tag === "call")
    const answers = messages.filter(r => r.msg._tag === "step_ok")
    assert.equal(messages.length, 1 + calls.length + answers.length)
    const owed = rows.flatMap(r => r.owed ?? []).map(cmd => cmd.id)
    const confirmed = rows.filter(r => r._tag === "confirmed").map(r => r.event.id)
    assert.equal(owed.length, 1 + calls.length)
    assert(owed.every(id => Number.isSafeInteger(id)))
    assert.equal(new Set(owed).size, owed.length)
    assert.deepEqual(confirmed, owed, "each command must have its own confirmation")
    for (const call of calls) {
      assert(typeof call.msg.id === "string" && call.msg.id.length > 0, "missing Save request ID")
      assert.equal(call.msg.operation, "save")
      assert.deepEqual(call.msg.input, { text: "milk" })
    }
    assert.deepEqual(answers.map(a => a.msg.cmd.id), calls.map(c => c.msg.id))
    for (const answer of answers) {
      assert.equal(answer.msg.cmd.operation, "save")
      assert.deepEqual(answer.msg.value.reply, milk)
      assert.deepEqual(answer.msg.value.writes['["notes"]'], [...imported, milk])
      saves.push(id)
    }
  }
  assert.equal(new Set(ids.values()).size, ids.size)
  const reads = readFileSync(join(root, "reads"), "utf8").trim().split("\n")
  assert.deepEqual(reads.toSorted(), [...ids.keys()].flatMap(name =>
    [`${name} notes.md`, `${name} policy.md`]).sort())
  return { ids, saves, reads }
}

test("retry cannot create a request from missing or corrupt caller state", t => {
  const path = join(fixture(t), "caller", "a")
  assert.throws(() => retry(path), { code: "ENOENT" })
  const original = begin(path)
  assert.throws(() => begin(path), { code: "EEXIST" })
  assert.equal(retry(path), original)
  writeFileSync(path, "not a saved request")
  assert.throws(() => retry(path))
})

const expected = {
  byRequest: "original", prefixed: "original", reuseName: "original",
  latest: "second", perDelivery: "third", offByOne: "third",
} satisfies Record<keyof typeof routes, string>

for (const [version, want] of Object.entries(expected)) {
  test(`${version}: lose A, open B, retry A and save`, t => exercise(t, "retry-a"))
  test(`${version}: the fresh B client writes only to B`, t => exercise(t, "create-b"))

  async function exercise(t: TestContext, saveOn: "create-b" | "retry-a") {
    const root = fixture(t)
    const read = (path: string) => readFileSync(join(root, path), "utf8")
    async function deliver(step: string) {
      const child = spawnSync(process.execPath, [join(import.meta.dirname, "deliver.ts"), root, version, step, saveOn],
        { timeout: 10000, encoding: "utf8" })
      assert.ifError(child.error)
      assert.equal(child.status, step === "create-a" ? 17 : 0, child.stderr)
      if (step === "create-a") assert.equal(child.stdout, "")
      else assert.deepEqual(JSON.parse(child.stdout), imported)
      return inspect(root)
    }
    function deliveries(want: string[]) {
      const sent = read("deliveries").trim().split("\n").map(line => JSON.parse(line))
      assert.deepEqual(sent.map(d => d.id), want)
      return sent.map(d => d.folder)
    }

    const first = await deliver("create-a")
    const a = read("caller/a")
    assert.equal(first.ids.size, 1)
    assert.deepEqual(first.saves, [])
    const [one] = deliveries([a])
    const original = first.ids.get(one)
    assert(original)

    const second = await deliver("create-b")
    const b = read("caller/b")
    assert.notEqual(a, b)
    assert.equal(second.ids.size, 2)
    const [firstAgain, two] = deliveries([a, b])
    assert.equal(firstAgain, one)
    assert.equal(second.ids.get(one), original)
    const other = second.ids.get(two)
    assert(other && other !== original)
    // Check B in a separate run so A and B still look identical in the retry comparison.
    if (saveOn === "create-b") {
      assert.deepEqual(second.saves, [other], "B's first client must write to B")
      return
    }
    assert.deepEqual(second.saves, [])

    const last = await deliver("retry-a")
    const [aFolder, bFolder, three] = deliveries([a, b, a])
    assert.deepEqual([aFolder, bFolder], [one, two])
    assert.equal(last.ids.get(one), original)
    assert.equal(last.ids.get(two), other)
    const result = last.ids.get(three)
    assert(result)
    assert.deepEqual(last.saves, [result])
    const selected = result === original ? "original" : result === other ? "second" : "third"
    assert.equal(selected, want)
    assert.equal(last.ids.size, want === "third" ? 3 : 2)
    if (want !== "third") assert.deepEqual(last.reads, second.reads)
    t.diagnostic(`identical lists, notebooks 1 → 2 → ${last.ids.size}, Save landed in ${selected}`)
  }
}
