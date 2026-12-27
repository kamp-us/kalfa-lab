// Research probe, not a requirement for replacement to succeed or fail.
// Run separately: sh packages/program/run --replacement
import assert from "node:assert/strict"
import { Effect, Exit } from "effect"
import { Program } from "@kalfa/program"
import { open } from "@kalfa/program/lab"
import { memoryJournal } from "@kampus/tea/mem"
import { Notes, NotesLive } from "./Notes.ts"
import { ImportNotes, Markdown, Rules } from "./Import.ts"

for (const count of [0, 1, 2]) {
  const journal = memoryJournal({ fenced: true })
  const reads: string[] = []
  const original = Effect.flatMap(open(Notes, ImportNotes, journal), host => host.client().outputs.active).pipe(
    Effect.provideService(Markdown, path => {
      reads.push(path)
      return path === "notes.md" ? ["cart", "login"] : ["deny"]
    }),
    Effect.provideService(Rules, lines => lines[0] === "allow"), Effect.scoped,
  )
  assert.deepEqual(await Effect.runPromise(Effect.flip(original)), { _tag: "PolicyRejected" })
  assert.deepEqual(reads, ["notes.md", "policy.md"])
  reads.length = 0

  // Same Notes declaration, different setup. Even the number of jobs can match.
  const replacement = Notes.implement(Effect.fn(function* (env) {
    const handlers = yield* NotesLive(env)
    for (let i = 0; i < count; i++) yield* Program.addInitializer(Effect.void)
    return handlers
  }))
  const attempt = await Effect.runPromiseExit(Effect.scoped(open(Notes, replacement, journal)))
  const again = await Effect.runPromise(Effect.result(original))
  const log = await journal.read('["Notes","log"]', 0)
  assert.equal(log._tag, "read")
  const records = log.entries.map(e => JSON.parse(e.record).record)
  console.log({
    count, replacement: Exit.isSuccess(attempt) ? "ready" : "failed",
    original: again._tag === "Success" ? again.success : again.failure._tag, reads,
    births: records.filter(r => r._tag === "birth").length,
    imports: records.filter(r => r.msg?._tag === "init_ok").length,
  })
}
