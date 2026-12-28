import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { isDeepStrictEqual as equal } from "node:util"
import { expect, it } from "@effect/vitest"
import { Program } from "@kalfa/program"
import { InboxLedger, ProcessLedger } from "@kalfa/program/ledger"
import { Effect, Option, Result, Schema, Stream } from "effect"
import { CALLS } from "./src/Bindings.ts"
import { round } from "./src/BorrowedLines.test-support.ts"
import { Script } from "./src/index.ts"
import { version } from "./src/Pack.test-support.ts"
import { lab } from "./src/PromptBinding.test-support.ts"
import { mailOf } from "./src/RoomFlow.test-support.ts"
import { comes, published, stream } from "./src/ScriptOrder.test-support.ts"
import { read } from "./src/Send.test-support.ts"
import * as brief from "./brief.fab.ts"

const desk = readFileSync(new URL("desk.fab", import.meta.url), "utf8")
const path = "src/cart.ts"
const declaration = Program.make("paper", {
  args: {},
  inputs: { go: Schema.Struct({}).annotate({ actions: [] }) },
  outputs: {},
  events: {},
  startup: { actions: [] },
  needs: [],
  provides: [brief.active],
})
const implementation = Program.implement(declaration, { inputs: { go: () => Effect.void } })
const paper = {
  declaration,
  version: version(14),
  program: Program.supervise(Result.getOrThrow(Program.bind({ declaration, implementation })), {
    restart: ProcessLedger.restartAfter([]),
  }),
}
const events = Schema.decodeUnknownSync(
  Schema.Struct({
    record: Schema.Struct({
      msg: Schema.Struct({
        value: Schema.Struct({
          events: Schema.Array(
            Schema.Struct({ event: Schema.Json, metadata: Schema.Struct({ origin: Schema.Json }) }),
          ),
        }),
      }),
    }),
  }),
)
const send = Schema.decodeUnknownSync(
  Schema.Struct({
    job: Schema.Struct({ id: Schema.String }),
    to: Schema.Struct({ id: Schema.String }),
    operation: Schema.String,
    version: Schema.String,
    input: Schema.Json,
  }),
)

type Book = "mine" | "other"
type Alias = "one" | "two"
const opposite = (book: Book) => (book === "mine" ? "other" : "mine")
const variants = ["original", "copy", "wrong first read", "shared cache", "position"] as const
type Variant = (typeof variants)[number]
type Order = "launch order" | "reverse"

// First discrepancy by observation. A wrong read of identical rows won't change the report.
function expected(variant: Variant, order: Order) {
  if (variant === "wrong first read") return { reads: "one/c1" }
  if (variant === "shared cache") return { reports: order === "reverse" ? "one/c2" : "two/c2" }
  if (variant === "position" && order === "reverse")
    return { inbox: "two/c2", sent: "two/c2", entered: "two/c2", reads: "two/c2", reports: "two/c2" }
  return {}
}

const exercise = Effect.fnUntraced(function* (first: Book, variant: Variant, order: Order) {
  const dir = mkdtempSync(join(tmpdir(), "desk-"))
  yield* Effect.addFinalizer(() => Effect.sync(() => rmSync(dir, { recursive: true, force: true })))
  const log = join(dir, "reads")
  writeFileSync(log, "")
  const notes = (book: Book, action: "seed" | "read" | "7" | "9") =>
    JSON.parse(
      execFileSync(process.execPath, [process.env.BRIEF_NOTES!, book, action], {
        cwd: dir,
        encoding: "utf8",
        timeout: 10000,
      }),
    )
  notes("mine", "seed")
  notes("other", "seed")
  const sources = new Map<string, Book>()
  const entered: string[] = []
  const cache = new Map<number, typeof brief.rows.Type>()
  const f = yield* lab({ id: 33, word: 42, order: true }, undefined, {
    bound: [],
    more: {
      scripts: { desk },
      steps: { brief },
      services: { paper },
      probe: {
        needs: [brief.need],
        supply: (to, contract) => {
          const name = sources.get(to.id)
          if (!name || contract !== brief.active) return undefined
          return {
            contract,
            call: () =>
              Effect.sync(() => {
                entered.push(to.id)
                const book = variant === "wrong first read" && entered.length === 1 ? opposite(name) : name
                const rows = Schema.decodeUnknownSync(brief.rows)(notes(book, "read"))
                if (variant === "copy") return structuredClone(rows)
                if (variant !== "shared cache") return rows
                if (!cache.has(rows.length)) cache.set(rows.length, rows)
                return cache.get(rows.length)!
              }),
          }
        },
      },
    },
  })
  const mine = yield* f.serve("mine", "paper"),
    other = yield* f.serve("other", "paper")
  expect(mine.to.id).not.toEqual(other.to.id)
  sources.set(mine.to.id, "mine")
  sources.set(other.to.id, "other")
  const wrong = yield* f.serve("wrong", "listener")
  const prompt = yield* f.prompt({ mine, other, wrong })
  // This pin permits `with` on a script, not on a native Program at the prompt.
  for (const [line, code] of [
    ["desk with { book: @missing } as blocked", "unknown-actor"],
    ["desk with { book: @wrong } as blocked", "binding"],
    ["brief with { book: @mine } as blocked", "unsupported"],
  ] as const) {
    expect(yield* prompt.line(line)).toMatchObject({ _tag: "refused", fault: { code } })
  }
  expect(yield* f.sends).toHaveLength(0)
  const start = Effect.fnUntraced(function* (alias: Alias, book: Book, index: number) {
    const to = { mine, other }[book].to
    expect(yield* prompt.line(`desk with { book: @${book} } as ${alias}`)).toMatchObject({
      _tag: "accepted",
    })
    const job = yield* f.job(index)
    const child = Script.childName(job.id, 0)
    const holder = yield* comes(
      "Brief child",
      f.ledger.transaction(tx =>
        Option.fromNullishOr(Result.getOrThrow(ProcessLedger.registration(tx, child)).holder),
      ),
      round,
    )
    expect(holder.program).toBe("/packs/sample/brief")
    const [launch] = yield* read(f.ledger, ProcessLedger.streamOf(job.name))
    expect(launch!.body).toMatchObject({ args: { borrowed: [{ role: "book", ...to }] } })
    return { job, child, id: holder.id, book, provider: to.id }
  })
  const jobs = { one: yield* start("one", first, 1), two: yield* start("two", opposite(first), 2) }
  expect(jobs.one.id).not.toBe(jobs.two.id)
  const history = Effect.fnUntraced(function* (alias: Alias) {
    const { job, child } = jobs[alias]
    const inbox = (yield* read(f.ledger, InboxLedger.streamOf(child))).map(row => {
      const { to, send, message } = mailOf(row)
      return { to: to.id, issuer: send.issuer, message }
    })
    const reports = published(yield* read(f.ledger, stream(job))).flatMap(
      row => events(row.body).record.msg.value.events,
    )
    return { inbox, reports }
  })
  const calls = Effect.gen(function* () {
    const names = yield* Stream.runCollect(f.ledger.streams(CALLS))
    return (yield* Effect.forEach(names, s => read(f.ledger, s)))
      .flat()
      .filter(row => row.type === "sent")
      .sort((a, b) => a.position - b.position)
      .map(row => send(row.body))
  })
  const planned: { alias: Alias; change: string; ids: number[] }[] = []
  const firstDifference: Record<string, string> = {}
  const check = Effect.fnUntraced(function* (at: string) {
    const compare = (key: string, actual: unknown, want: unknown) => {
      if (!equal(actual, want)) firstDifference[key] ??= at
    }
    for (const alias of ["one", "two"] as const) {
      const { job, id } = jobs[alias],
        scans = planned.filter(row => row.alias === alias)
      const { inbox, reports } = yield* history(alias)
      compare(
        "inbox",
        inbox,
        scans.map(({ change }) => ({
          to: id,
          issuer: job.id,
          message: { _tag: "review", data: { path, change } },
        })),
      )
      compare(
        "reports",
        reports,
        scans.map(({ change, ids }) => ({
          event: { _tag: "event", name: "reported", data: { path, change, ids } },
          metadata: { origin: { by: "typed", words: `@${alias} scan` } },
        })),
      )
    }
    compare(
      "sent",
      yield* calls,
      planned.map(({ alias }) => ({
        job: { id: jobs[alias].id },
        to: { id: jobs[alias].provider },
        operation: "active",
        version: "1",
        input: {},
      })),
    )
    compare(
      "entered",
      entered,
      planned.map(({ alias }) => jobs[alias].provider),
    )
    const reads = readFileSync(log, "utf8")
    const books = planned.map(({ alias }) => jobs[alias].book)
    compare("reads", reads, books.map(book => book + "\n").join(""))
    if (variant === "wrong first read") {
      // Don't give this control credit for a missing or additional read.
      const actualPlan = books.map((book, i) => (i === 0 ? opposite(book) : book))
      expect(reads).toBe(actualPlan.map(book => book + "\n").join(""))
    }
  })
  const scan = Effect.fnUntraced(function* (alias: Alias, change: string, ids: number[]) {
    // Simulate a caller dispatching by launch position. Don't change the expected alias.
    const target = variant === "position" ? (planned.length % 2 === 0 ? "one" : "two") : alias
    planned.push({ alias, change, ids })
    expect(yield* prompt.line(`@${target} scan --path ${path} --change ${change}`)).toMatchObject({
      _tag: "accepted",
    })
    yield* comes(
      "applied report",
      Effect.gen(function* () {
        const count = (yield* history("one")).reports.length + (yield* history("two")).reports.length
        return count >= planned.length ? Option.some(count) : Option.none()
      }),
      round,
    )
    yield* check(`${alias}/${change}`)
  })
  yield* check("launch")
  yield* scan("one", "c1", [7, 9])
  yield* scan("two", "c1", [7, 9])
  notes(first, "7")
  notes(opposite(first), "9")
  const lastPair = order === "reverse" ? (["two", "one"] as const) : (["one", "two"] as const)
  for (const alias of lastPair) yield* scan(alias, "c2", alias === "one" ? [9] : [7])
  expect(firstDifference).toEqual(expected(variant, order))
  if (variant === "shared cache") {
    // Both jobs report the FIRST post-archive book. Check the actual wrong data too.
    for (const alias of lastPair) {
      const { reports } = yield* history(alias)
      expect(reports).toHaveLength(2)
      expect(reports[1]!.event).toEqual({
        _tag: "event",
        name: "reported",
        data: { path, change: "c2", ids: order === "reverse" ? [7] : [9] },
      })
    }
  }
})

for (const first of ["mine", "other"] as const) {
  for (const order of ["launch order", "reverse"] as const) {
    for (const variant of variants) {
      it.effect(
        `${variant}, one uses ${first}, ${order}`,
        () => exercise(first, variant, order).pipe(Effect.scoped),
        { timeout: 60000 },
      )
    }
  }
}
