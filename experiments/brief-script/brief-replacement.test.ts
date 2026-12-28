import { execFileSync } from "node:child_process"
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { expect, it } from "@effect/vitest"
import { ProcessLedger } from "@kalfa/program/ledger"
import { Effect, Option, Result, Schema, Stream } from "effect"
import { CALLS } from "./src/Bindings.ts"
import { round } from "./src/BorrowedLines.test-support.ts"
import { Script } from "./src/index.ts"
import { lab } from "./src/PromptBinding.test-support.ts"
import { comes, published, stream } from "./src/ScriptOrder.test-support.ts"
import { read } from "./src/Send.test-support.ts"
import * as brief from "./brief.fab.ts"
import { desk, events, paper, send } from "./desk.ts"

const versions = ["reopen", "move", "independent", "copy", "split"] as const
type Version = (typeof versions)[number]
const client = dirname(process.env.BRIEF_NOTES!)
const path = "cart.ts"
const run = (cwd: string, file: string, ...args: string[]) =>
  execFileSync(process.execPath, [join(client, file), ...args], { cwd, encoding: "utf8", timeout: 10000 })

function books(root: string, selected: 7 | 8) {
  // Same inputs, request IDs, saved answers and rows. Independent creation, not a copy.
  function seed(name: string) {
    const cwd = join(root, name)
    mkdirSync(cwd)
    run(cwd, "lab/whole/lost.ts", "lose", "after", String(selected))
    const receipt = JSON.parse(readFileSync(join(cwd, "pending"), "utf8"))
    expect(receipt).toEqual({
      note: selected,
      pending: { _tag: "OutcomeUnknown", id: "007", notebook: expect.any(String) },
    })
    return receipt.pending
  }
  const pending = seed("original")
  expect(seed("second").notebook).not.toBe(pending.notebook)
  const identify = (dir: string) => {
    const { dev, ino } = statSync(join(root, dir), { bigint: true })
    return `${dev}:${ino}`
  }
  const original = identify("original/book"),
    independent = identify("second/book")
  expect(independent).not.toBe(original)
  const replace = (version: Version) => {
    const same = version === "move" || version === "reopen"
    if (version === "move") renameSync(join(root, "original/book"), join(root, "moved"))
    if (version === "copy") cpSync(join(root, "original/book"), join(root, "copy"), { recursive: true })
    const current = version === "move" ? "moved" : "original/book"
    const source = same ? current : version === "copy" ? "copy" : "second/book"
    const reader = identify(source)
    expect(identify(current)).toBe(original)
    expect(reader === original).toBe(same)
    if (version === "copy") expect(reader).not.toBe(independent)
    return { current, source, reader, same }
  }
  return { pending, original, independent, replace }
}

const exercise = Effect.fnUntraced(function* (version: Version, selected: 7 | 8) {
  const root = mkdtempSync(join(tmpdir(), "replacement-"))
  yield* Effect.addFinalizer(() => Effect.sync(() => rmSync(root, { recursive: true, force: true })))
  const { pending, original, independent, replace } = books(root, selected)
  const remaining = [{ id: 15 - selected, text: "Check cart.ts" }]
  const found = { target: { edit: selected === 7 ? 41 : 42 } }
  // Rule out a missing request: the second book can answer its own caller before we test the first.
  expect(JSON.parse(run(root, "reopen.ts", "verify-second", "second/book"))).toEqual({
    rows: remaining,
    recovered: found,
    visits: [
      ["active", independent],
      ["recover", independent],
    ],
  })
  const sourceOf = new Map<string, string[]>()
  const observations: unknown[] = []
  const f = yield* lab({ id: 34, word: 42, order: true }, undefined, {
    bound: [],
    more: {
      steps: { brief },
      scripts: { desk },
      services: { paper },
      probe: {
        needs: [brief.need],
        supply: (to, contract) => {
          const args = sourceOf.get(to.id)
          if (!args || contract !== brief.active) return undefined
          return {
            contract,
            call: () =>
              Effect.sync(() => {
                const observed = JSON.parse(run(root, "reopen.ts", "scan", ...args))
                observations.push({ provider: to.id, ...observed })
                return Schema.decodeUnknownSync(brief.rows)(observed.rows)
              }),
          }
        },
      },
    },
  })
  const mine = yield* f.serve("mine", "paper")
  sourceOf.set(mine.to.id, ["original/book"])
  const prompt = yield* f.prompt({ mine })
  expect(yield* prompt.line("desk with { book: @mine } as one")).toMatchObject({ _tag: "accepted" })
  const job = yield* f.job(1)
  const child = Script.childName(job.id, 0)
  const registration = f.ledger.transaction(tx =>
    Option.fromNullishOr(Result.getOrThrow(ProcessLedger.registration(tx, child)).holder),
  )
  const step = yield* comes("Brief child", registration, round)
  expect(step.program).toBe("/packs/sample/brief")
  const reports = Effect.map(read(f.ledger, stream(job)), rows =>
    published(rows).flatMap(row => events(row.body).record.msg.value.events),
  )
  const expectedReports: unknown[] = [],
    expectedCalls: unknown[] = [],
    expectedObservations: unknown[] = []
  const scan = Effect.fnUntraced(function* (
    holder: typeof mine,
    change: string,
    rows: typeof remaining,
    readBook: string,
    lookupBook: string,
    recovered: unknown,
  ) {
    const now = yield* f.prompt({ mine: holder })
    expect(yield* now.line(`@one scan --path ${path} --change ${change}`)).toMatchObject({ _tag: "accepted" })
    const provider = holder.to.id
    expectedReports.push({
      event: { _tag: "event", name: "reported", data: { path, change, ids: rows.map(r => r.id) } },
      metadata: { origin: { by: "typed", words: "@one scan" } },
    })
    expectedCalls.push({
      job: { id: step.id },
      to: { id: provider },
      operation: "active",
      version: "1",
      input: {},
    })
    expectedObservations.push({
      provider,
      rows,
      recovered,
      visits: [
        ["active", readBook],
        ["recover", lookupBook],
      ],
    })
    const applied = yield* comes(
      "applied report",
      Effect.map(reports, all => (all.length >= expectedReports.length ? Option.some(all) : Option.none())),
      round,
    )
    expect(applied).toEqual(expectedReports)
    const names = yield* Stream.runCollect(f.ledger.streams(CALLS))
    const sent = (yield* Effect.forEach(names, s => read(f.ledger, s)))
      .flat()
      .filter(row => row.type === "sent")
      .sort((a, b) => a.position - b.position)
    expect(sent.map(row => send(row.body))).toEqual(expectedCalls)
    expect(observations).toEqual(expectedObservations)
    const saved = yield* f.ledger.transaction(
      tx => Result.getOrThrow(ProcessLedger.registration(tx, job.name, job.id)).holder?.args,
    )
    expect(saved).toMatchObject({ borrowed: [{ role: "book", ...mine.to }] })
  })
  yield* scan(mine, "c1", remaining, original, original, found)
  yield* f.stop(mine.to.name)
  const { current, source, reader, same } = replace(version)
  const next = yield* f.serve("mine", "paper")
  expect(next.to.id).not.toBe(mine.to.id)
  sourceOf.set(next.to.id, version === "split" ? [source, current] : [source])
  const lookup = version === "split" ? original : reader
  const recovered = version === "independent" ? { error: pending } : found
  yield* scan(next, "c2", remaining, reader, lookup, recovered)
  expect(JSON.parse(run(root, "reopen.ts", "edit", current))).toEqual({
    visits: [
      ["archive", original],
      ["active", original],
    ],
    rows: [],
  })
  yield* scan(next, "c3", same ? [] : remaining, reader, lookup, recovered)
})

for (const selected of [7, 8] as const)
  for (const version of versions) {
    it.effect(
      `${version}, original Archive ${selected}`,
      () => exercise(version, selected).pipe(Effect.scoped),
      { timeout: 60000 },
    )
  }
