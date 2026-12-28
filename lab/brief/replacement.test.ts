import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { memoryJournal } from "@kampus/tea/mem"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { Effect, Schema } from "effect"
import { Notes, NotesLive } from "../../examples/notes/whole/Notes.ts"
import { CanRead, Load } from "../../examples/notes/whole/Theme.ts"
import { Brief, using } from "./Brief.ts"

// Reuse the real lost Archive. Only the caller's receipt crosses the process boundary.
const Receipt = Schema.TaggedStruct("OutcomeUnknown", { notebook: Schema.NonEmptyString, id: Schema.Literal("007") })
function seed(dir: string, note: number) {
  mkdirSync(dir)
  execFileSync(process.execPath, [join(import.meta.dirname, "../whole/lost.ts"), "lose", "after", String(note)], {
    cwd: dir, timeout: 10000,
  })
  const saved = JSON.parse(readFileSync(join(dir, "pending"), "utf8"))
  assert.equal(saved.note, note)
  return Schema.decodeUnknownSync(Receipt)(saved.pending)
}

const versions = ["reopen", "move", "independent", "copy", "split"] as const
for (const note of [7, 8]) for (const version of versions) {
  test(`one Brief, ${version} after Archive ${note}`, async t => {
    const root = mkdtempSync(join(tmpdir(), "brief-"))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    const pending = seed(join(root, "a"), note)
    const other = seed(join(root, "b"), note)
    assert.notEqual(pending.notebook, other.notebook)
    const remaining = note === 7 ? 8 : 7
    const edit = { edit: note === 7 ? 41 : 42 }
    const visits: string[] = []

    // Open the chosen book for just one action. Observe actual output and operation entries.
    const mount = Effect.fnUntraced(function* (book: string) {
      const log = fileJournal(join(root, book), { fenced: true })
      const counted = Notes.implement(env => Effect.map(NotesLive(env), live => ({
        outputs: { ...live.outputs, active: Effect.suspend(() => {
          visits.push(`read ${book}`)
          return live.outputs.active
        }) },
        operations: { ...live.operations, archive: (input: { readonly id: number }) => Effect.suspend(() => {
          visits.push(`archive ${book}`)
          return live.operations.archive(input)
        }) },
      })))
      const host = yield* open(Notes, counted, log)
      const records = Effect.promise(async () => {
        const read = await log.read('["Notes","log"]', 0)
        assert.equal(read._tag, "read")
        return read.entries.map(e => e.record)
      })
      const lookup = Effect.fnUntraced(function* (receipt: typeof Receipt.Type) {
        const before = yield* records
        visits.push(`lookup ${book}`)
        const result = yield* Effect.match(host.recover(receipt).operations.archive({ id: note }), {
          onSuccess: target => target, onFailure: error => error,
        })
        assert.deepEqual(yield* records, before)
        return result
      })
      return { ...host.client(), lookup }
    })
    const lookup = (book: string, receipt = pending) =>
      Effect.scoped(Effect.flatMap(mount(book), host => host.lookup(receipt)))
    const checkVisits = (...expected: string[]) => assert.deepEqual(visits.splice(0), expected)

    await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      assert.deepEqual(yield* lookup("b/book", other), edit)
      checkVisits("lookup b/book")
      let original = "a/book"
      let selected = original
      const active = Effect.suspend(() => Effect.scoped(Effect.flatMap(mount(selected), book => book.outputs.active)))
      const journal = memoryJournal({ fenced: true })
      const brief = yield* open(Brief, using(active), journal)
      const review = (change: string, ids: number[]) => Effect.gen(function* () {
        const input = { path: "cart.ts", change }
        const reply = yield* brief.client(change).operations.review(input)
        assert.deepEqual(reply, { ...input, ids })
      })
      yield* review("first", [remaining])
      assert.deepEqual(yield* lookup(original), edit)
      checkVisits("read a/book", "lookup a/book")

      if (version === "move") {
        renameSync(join(root, original), join(root, "moved"))
        original = "moved"
      }
      if (version === "copy") cpSync(join(root, original), join(root, "copy"), { recursive: true })
      const connected = version === "reopen" || version === "move"
      selected = connected ? original : version === "copy" ? "copy" : "b/book"
      // The split helper asks A about its old request even though Brief reads B.
      const recoveredFrom = version === "split" ? original : selected
      const answer = version === "independent" ? pending : edit
      yield* review("second", [remaining])
      assert.deepEqual(yield* lookup(recoveredFrom), answer)
      checkVisits(`read ${selected}`, `lookup ${recoveredFrom}`)

      yield* Effect.scoped(Effect.flatMap(mount(original), book => book.operations.archive({ id: remaining })))
      checkVisits(`archive ${original}`)
      const before = yield* Effect.promise(() => journal.read('["Brief","log"]', 0))
      yield* review("second", [remaining])
      checkVisits()
      assert.deepEqual(yield* Effect.promise(() => journal.read('["Brief","log"]', 0)), before)
      yield* review("third", connected ? [] : [remaining])
      assert.deepEqual(yield* lookup(recoveredFrom), answer)
      checkVisits(`read ${selected}`, `lookup ${recoveredFrom}`)
    })).pipe(
      Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => "dark"),
      Effect.timeout("10 seconds"),
    ))
  })
}
