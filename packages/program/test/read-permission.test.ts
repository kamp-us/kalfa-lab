import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import { Context, Effect, Schema } from "effect"
import { fileJournal } from "@kampus/tea/node"
import { Program } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { Notes } from "./Notes.ts"
import { ImportNotes, Markdown, Rules } from "./Import.ts"

class ReadDenied extends Schema.TaggedError<ReadDenied>()("ReadDenied", { path: Schema.String }) {}
class CanRead extends Context.Service<CanRead, (path: string) => boolean>()("CanRead") {}

const checkRead = Effect.fn(function* (path: string) {
  const canRead = yield* CanRead
  if (!canRead(path)) return yield* new ReadDenied({ path })
})

const CheckedImport = Notes.implement(Effect.fn(function* (env) {
  yield* Program.addInitializer(checkRead("notes.md"))
  return yield* ImportNotes(env)
}))

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "notes-permission-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const journal = fileJournal(join(dir, "journal"), { fenced: true })
  const write = (file: string, text: string) => writeFileSync(join(dir, file), text)
  const trace: string[] = []
  const inspect = async () => {
    const log = await journal.read('["Notes","log"]', 0)
    assert.equal(log._tag, "read")
    // Keep the full entries: text outside the decoded record would otherwise go unnoticed.
    return log.entries.map(entry => entry.record)
  }
  const attempt = (allow: boolean) => {
    trace.length = 0
    return open(Notes, CheckedImport, journal).pipe(
      Effect.provideService(CanRead, path => {
        trace.push(`check ${path}`)
        return allow
      }),
      Effect.provideService(Markdown, path => {
        trace.push(`read ${path}`) // Count the attempt even if the file is missing.
        return readFileSync(join(dir, path), "utf8").split("\n")
      }),
      Effect.provideService(Rules, lines => {
        trace.push(`policy ${lines[0]}`)
        return lines[0] === "allow"
      }),
    )
  }
  const refuse = (allow: boolean) => Effect.runPromise(Effect.scoped(Effect.flip(attempt(allow))))
  const active = (allow: boolean) => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* attempt(allow)
    const log = yield* Effect.promise(inspect)
    const rows = log.map(line => JSON.parse(line).record)
    const answers = rows.filter(r => r.msg?._tag === "init_ok")
    assert.equal(answers.length, 1)
    const command = rows[0].owed[0].id
    assert(Number.isSafeInteger(command))
    assert.deepEqual(JSON.parse(answers[0].id), ["answer", command, 0])
    assert.deepEqual(rows.filter(r => r._tag === "applied").map(r => r.sourceId), [answers[0].id])
    assert.deepEqual(rows.filter(r => r._tag === "confirmed").map(r => r.event.id), [command])
    return yield* host.client().outputs.active
  })))
  return { write, trace, inspect, refuse, active }
}

const check = "check notes.md"
const reads = [check, "read notes.md", "read policy.md"]
function denied(error: unknown) {
  assert(error instanceof ReadDenied)
  assert.equal(error.path, "notes.md")
}

function checkPending(pending: string[]) {
  assert.equal(pending.length, 1)
  const { _tag, state, owed } = JSON.parse(pending[0]!).record
  assert.equal(_tag, "birth")
  assert.equal(state.cells, null)
  assert(typeof state.notebook === "string" && state.notebook.length > 0)
  assert.equal(owed.length, 1)
  assert(Number.isSafeInteger(owed[0].id))
  assert.deepEqual(owed[0].effect, { _tag: "init" })
  assert.doesNotMatch(JSON.stringify(pending), /cart|login|rice/)
}

test("an early refusal doesn't need either file to exist", async t => {
  const { refuse, trace, inspect } = fixture(t)
  denied(await refuse(false))
  assert.deepEqual(trace, [check])
  checkPending(await inspect())
})

test("a refused read and a rejected import leave the same pending creation, but do different work", async t => {
  const { write, trace, inspect, refuse, active } = fixture(t)
  write("notes.md", "cart\nlogin")
  write("policy.md", "allow")
  denied(await refuse(false))
  assert.deepEqual(trace, [check])
  const pending = await inspect()
  checkPending(pending)

  write("policy.md", "deny")
  assert.deepEqual(await refuse(true), { _tag: "PolicyRejected" })
  assert.deepEqual(trace, [...reads, "policy deny"])
  assert.deepEqual(await inspect(), pending)

  write("notes.md", "rice")
  denied(await refuse(false))
  assert.deepEqual(trace, [check])
  assert.deepEqual(await inspect(), pending)

  write("policy.md", "allow")
  const rice = [{ id: 7, text: "rice" }]
  assert.deepEqual(await active(true), rice)
  assert.deepEqual(trace, [...reads, "policy allow"])
  const completed = await inspect()
  assert.deepEqual(completed.filter(line => JSON.parse(line).record._tag === "birth"), pending)
  assert.doesNotMatch(JSON.stringify(completed), /cart|login/)

  // Creation is over. This is not an access check on a live notebook.
  write("notes.md", "bread")
  write("policy.md", "deny")
  assert.deepEqual(await active(false), rice)
  assert.deepEqual(trace, [])
  assert.deepEqual(await inspect(), completed)
})
