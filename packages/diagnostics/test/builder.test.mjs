import assert from "node:assert/strict"
import test from "node:test"
import { Effect, Exit, Option, Redacted, Schema } from "effect"
import * as D from "@kalfa/diagnostics/Diagnostic"
import * as S from "@kalfa/diagnostics/Diagnostics"
import * as T from "@kalfa/diagnostics/TestDiagnostics"
import * as H from "@kalfa/diagnostics/Hidden"

const unknown = "fabsh/unknown-name", unavailable = "fabsh/unavailable-value"
const explanations = { [unknown]: " Never declared. ", [unavailable]: "The call failed." }
const codes = Object.fromEntries(Object.entries(explanations).map(([code, explain]) => [code, D.make(code, { explain })]))
const repo = { _tag: "repo", path: "overnight.fab", line: 11 }
const home = { _tag: "home", path: "$CONFIG_DIR/plan", line: 1, column: 3 }
const env = { _tag: "environment", name: "API_PORT" }, flag = { _tag: "flag", name: "--port" }
const text = { message: "Unknown name $proposal", location: repo, hint: "Use .reason" }
const fields = { severity: "error", ...text }
class Failure extends Error {
  constructor(code) { super(text.message); this.code = code }
  get diagnostic() { return D.carry(codes[this.code], { ...structuredClone(text), severity: "warning", code: unavailable }) }
}
function read(code) {
  const found = D.fromError(new Failure(code))
  assert.ok(Option.isSome(found))
  const { declared, fields: actual } = found.value
  assert.equal(declared.code, code)
  assert.equal(declared.explain, explanations[code])
  assert.deepEqual(actual, fields)
  return [declared, actual]
}

test("declarations, direct errors only, and display locations", () => {
  for (const code of ["Fabsh/name", "1x/y", "no-slash", "a/b/c", "a/b--c", "a/b_c"])
    assert.throws(() => D.make(code, { explain: "Reason" }))
  assert.throws(() => D.make("a/b", { explain: " \t" }))
  const error = new Failure(unknown)
  assert.ok(Option.isSome(D.fromError({ diagnostic: error.diagnostic })))
  for (const value of [null, error.diagnostic, { cause: error }, { diagnostic: { declared: codes[unknown], fields } }])
    assert.ok(Option.isNone(D.fromError(value)))
  assert.deepEqual([repo, home, env, flag, { _tag: "repo", path: "." }].map(D.formatLocation),
    ["overnight.fab:11", "$CONFIG_DIR/plan:1:3", "environment variable API_PORT", "flag --port", "."])
})

const expected = [unknown, unavailable, unavailable].map(code => ({ ...fields, code }))
expected.push({ ...fields, code: unknown, location: home }, { ...fields, code: unknown, location: env },
  { ...fields, code: unavailable, location: flag, severity: "warning", message: "Port ignored", hint: "Remove it" })
function submit(row) {
  const { code, ...details } = structuredClone(row)
  if (details.location._tag === "repo") return S.report(...read(code))
  return S.report(codes[code], { ...details, code: unknown, extra: "omit" })
}
const badLocations = [
  ...["/file", "../file", "~/file", "a//b", "C:/file", "."].map(path => ({ ...repo, path })),
  { ...repo, line: 0 }, { ...repo, column: 0 }, { _tag: "repo", path: "file", column: 1 },
  { ...home, path: "~login/file" }, { ...env, line: 1 }, { ...env, name: "1BAD" },
  { ...flag, column: 2 }, { ...flag, name: "--port=3" }
]
const invalid = [{ message: " \n" }, { hint: "\t" }, { severity: "fatal" }, ...badLocations.map(location => ({ location }))]
// 6 valid + 17 invalid submissions here; 6 valid + 1 invalid below.
test("a caller's service receives exactly the checked reports", () => {
  const received = [], seen = []
  const service = { report(row) { received.push(row); return Effect.sync(() => { seen.push(row) }) } }
  const run = effect => Effect.runSyncExit(Effect.provideService(effect, S.Diagnostics, service))
  for (const row of expected) assert.ok(Exit.isSuccess(run(submit(row))))
  for (const patch of invalid) {
    const exit = run(S.report(codes[unknown], { ...fields, ...patch }))
    assert.ok(Exit.hasDies(exit) && !Exit.hasFails(exit), JSON.stringify(patch))
  }
  assert.deepEqual(received, expected)
  assert.deepEqual(seen, expected)
})

test("collector preserves order and repeats, rejects bad input, and resets between builds", () => {
  const collect = effect => Effect.runSync(effect.pipe(Effect.provide(T.layer)))
  const submissions = expected.map(submit)
  const rows = collect(Effect.gen(function* () {
    const before = yield* T.reported
    for (const submission of submissions) yield* submission
    const rejected = yield* Effect.exit(S.report(codes[unknown], { ...fields, hint: " " }))
    return [before, Exit.hasDies(rejected), yield* T.reported, yield* T.reported]
  }))
  assert.deepEqual(rows, [[], true, expected, expected])
  assert.deepEqual(collect(T.reported), [])
})

test("only the in-process cause retains the private value", () => {
  const secret = { token: "not for export" }
  assert.ok(!Schema.is(H.Cause)(secret))
  const hidden = Schema.decodeUnknownSync(H.Cause)(Redacted.make(secret))
  assert.deepEqual(Redacted.value(hidden), secret)
  const json = Schema.toCodecJson(H.Cause)
  assert.equal(H.placeholder, "<redacted>")
  assert.equal(Schema.encodeSync(json)(hidden), H.placeholder)
  assert.equal(Redacted.value(Schema.decodeUnknownSync(json)(H.placeholder)), undefined)
})
