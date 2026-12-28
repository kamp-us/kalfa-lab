import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { memoryJournal } from "@kampus/tea/mem"
import { fileJournal } from "@kampus/tea/node"
import { open } from "@kalfa/program/lab"
import { Effect, Ref, Schema } from "effect"
import { Notes, NotesLive } from "../../examples/notes/whole/Notes.ts"
import { CanRead, Load } from "../../examples/notes/whole/Theme.ts"
import { Brief, type Reader, Unavailable, using } from "./Brief.ts"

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

const versions = ["reopen", "move", "independent", "copy", "split", "reread"] as const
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

    // Observe handler entries inside each mounted book, separately from the caller.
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
    const checkVisits = (...expected: string[]) => assert.deepEqual(visits.splice(0), expected)

    await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      // The test chooses the reader. Brief gets neither a host nor a filename.
      const current = yield* Ref.make<Reader>(Effect.fail(new Unavailable()))
      const active = Effect.flatten(Ref.get(current))
      const journal = memoryJournal({ fenced: true })
      const brief = yield* open(Brief, using(active), journal)
      const history = Effect.promise(async () => {
        const log = await journal.read('["Brief","log"]', 0)
        assert.equal(log._tag, "read")
        return log.entries.map(e => e.record)
      })
      const expected = new Map<string, unknown>()
      const review = (change: string, ids: number[]) => Effect.gen(function* () {
        const input = { path: "cart.ts", change }
        const data = { ...input, ids }
        assert.deepEqual(yield* brief.client(change).operations.review(input), data)
        expected.set(change, [{ _tag: "event", name: "reported", data }])
        const rows = (yield* history).map(line => JSON.parse(line).record)
        const messages = rows.filter(row => row._tag === "message")
        const applied = rows.filter(row => row._tag === "applied")
        assert.deepEqual(applied.map(row => row.sourceId), messages.map(row => row.id))
        const answers = messages.filter(row => row.msg._tag === "step_ok")
        assert.deepEqual(answers.map(({ msg }) => [msg.cmd.id, msg.value.events]), [...expected])
      })
      let original = "a/book"
      yield* Effect.scoped(Effect.gen(function* () {
        const a = yield* mount(original)
        const b = yield* mount("b/book")
        assert.deepEqual(yield* b.lookup(other), edit)
        checkVisits("lookup b/book")
        yield* Ref.set(current, a.outputs.active)
        yield* review("first", [remaining])
        assert.deepEqual(yield* a.lookup(pending), edit)
        checkVisits("read a/book", "lookup a/book")
      }))

      if (version === "move") {
        renameSync(join(root, original), join(root, "moved"))
        original = "moved"
      }
      if (version === "copy") cpSync(join(root, original), join(root, "copy"), { recursive: true })
      const editor = yield* mount(original)
      const disconnected = version === "copy" || version === "independent" || version === "split"
      const selected = !disconnected ? original : version === "copy" ? "copy" : "b/book"
      const book = disconnected ? yield* mount(selected) : editor
      yield* Ref.set(current, book.outputs.active)
      const helper = version === "split" ? editor : book
      const answer = version === "independent" ? pending : edit
      const checkLookup = Effect.gen(function* () {
        assert.deepEqual(yield* helper.lookup(pending), answer)
        checkVisits(`lookup ${version === "split" ? original : selected}`)
      })
      yield* review("second", [remaining])
      checkVisits(`read ${selected}`)
      yield* checkLookup
      assert.deepEqual(yield* editor.operations.archive({ id: remaining }), { edit: edit.edit + 1 })
      assert.deepEqual(yield* editor.outputs.active, [])
      checkVisits(`archive ${original}`, `read ${original}`)

      const before = yield* history
      // A faulty caller reads again before requesting the same stored report.
      if (version === "reread") yield* active
      yield* review("second", [remaining])
      checkVisits(...(version === "reread" ? [`read ${original}`] : []))
      assert.deepEqual(yield* history, before)
      const last = disconnected ? [remaining] : []
      yield* review("third", last)
      checkVisits(`read ${selected}`)
      yield* checkLookup
    })).pipe(
      Effect.provideService(CanRead, () => true), Effect.provideService(Load, () => "dark"),
      Effect.timeout("10 seconds"),
    ))
  })
}
