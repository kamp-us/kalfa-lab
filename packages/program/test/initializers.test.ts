import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test, { type TestContext } from "node:test"
import { memoryJournal } from "@kampus/tea/mem"
import { open } from "@kalfa/program/lab"
import { Context, Effect, Option } from "effect"
import { Notes, NotesLive } from "./Notes.ts"

class Markdown extends Context.Service<Markdown, (path: string) => string[]>()("Markdown") {}

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "notes-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const write = (name: string, text: string) => writeFileSync(join(dir, name), text)
  write("notes.md", "cart\nlogin")
  write("policy.md", "allow")
  const reads: string[] = []
  const read = (name: string) => {
    reads.push(name)
    return readFileSync(join(dir, name), "utf8").split("\n")
  }
  // A FencedJournal has no open method. Observe even the first read, not just a nonempty log.
  const base = memoryJournal({ fenced: true })
  const calls: string[] = []
  const journal = new Proxy(base, {
    get(target, key) {
      const value = Reflect.get(target, key)
      if (typeof value !== "function") return value
      return (...args: unknown[]) => {
        calls.push(String(key))
        return Reflect.apply(value, target, args)
      }
    },
  })
  return { read, reads, write, base, journal, calls }
}

for (const source of ["direct", "optional service"]) {
  test(`construction before a missing Save: ${source}`, async t => {
    const { read, reads, journal, calls } = fixture(t)
    let constructed = 0
    const broken = Notes.implement(Effect.fn(function* (env) {
      const handlers = yield* NotesLive(env)
      constructed++
      const files = yield* Effect.serviceOption(Markdown)
      const load = source === "direct" ? read : Option.getOrUndefined(files)
      load?.("notes.md")
      load?.("policy.md")
      assert(Reflect.deleteProperty(handlers.operations, "save"))
      return handlers
    }))
    const start = open(Notes, broken, journal).pipe(Effect.provideService(Markdown, read), Effect.scoped)
    await assert.rejects(Effect.runPromise(start), /save/)
    assert.equal(constructed, 1)
    assert.deepEqual(calls, [])
    t.diagnostic(`${constructed} construction, ${reads.length} file reads, ${calls.length} journal calls`)
    assert.deepEqual(reads, source === "direct" ? ["notes.md", "policy.md"] : [])
  })
}
