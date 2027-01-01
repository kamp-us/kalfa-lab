import assert from 'node:assert/strict'
import { Program } from '@kalfa/program'
import { memoryJournal } from '@kampus/tea/mem'
import { Effect, Schema as S } from 'effect'

export async function check(open) {
  const failures = [], seen = []
  let turns = 0
  const store = () => memoryJournal({ fenced: true })
  const a = store(), b = store(), plain = store()
  const make = (name, args) => Program.make(name, {
    args, operations: { check: { input: S.Struct({ commit: S.String }), success: S.String, error: S.Never } },
    outputs: {}, events: {}
  })
  const review = make('Review', { repository: S.NonEmptyString, options: S.Struct({ branch: S.NonEmptyString, depth: S.Int }) })
  const bare = make('Bare', {})
  const reply = (args, commit, n) => JSON.stringify([args.repository, args.options?.branch, args.options?.depth, commit, n])
  const implement = p => p.implement(({ args }) => {
    seen.push(structuredClone(args))
    return Effect.succeed({ outputs: {}, operations: {
      check: ({ commit }) => Effect.succeed(reply(args, commit, ++turns))
    } })
  })
  const setup = implement(review), noArgs = implement(bare)
  const run = body => Effect.runPromise(Effect.scoped(Effect.gen(body)))
  async function test(label, body) {
    try { await body() } catch (cause) { failures.push(new Error(label, { cause })) }
  }
  const reject = (label, ...args) => test(label, async () => {
    const before = seen.length
    await assert.rejects(run(function* () { yield* open(review, setup, a, ...args) }))
    assert.equal(seen.length, before)
  })
  const original = { repository: 'elm', options: { branch: 'trunk', depth: 7 } }
  const other = { repository: 'oak', options: { branch: 'dev', depth: 2 } }
  const nested = patch => ({ ...original, options: { ...original.options, ...patch } })
  await reject('absent')
  await reject('missing repository', { options: original.options })
  await reject('missing options', { repository: 'elm' })
  await reject('string depth', nested({ depth: '7' }))
  await reject('missing depth', { ...original, options: { branch: 'trunk' } })
  await reject('empty repository', { ...original, repository: '' })
  await reject('fractional depth', nested({ depth: 1.5 }))
  await reject('extra key', { ...original, token: true })
  await reject('extra option', nested({ tag: 'x' }))

  const call = (host, id, commit) => host.client(id).operations.check({ commit })
  const fresh = (host, id, commit, expected) => Effect.gen(function* () {
    const n = turns + 1
    assert.equal(yield* call(host, id, commit), reply(expected, commit, n))
  })
  const start = (journal, expected, ...args) => Effect.gen(function* () {
    const before = seen.length
    const host = yield* (args.length ? open(review, setup, journal, ...args) : open(bare, noArgs, journal))
    assert.deepEqual(seen.slice(before), [expected])
    return host
  })
  let first
  await test('launch and caller mutation', () => run(function* () {
    const input = structuredClone(original)
    const host = yield* start(a, original, input)
    first = reply(original, 'abc', turns + 1)
    assert.equal(yield* call(host, 'r1', 'abc'), first)
    input.repository = 'ash'
    input.options.depth = 99
    yield* fresh(host, 'r2', 'def', original)
  }))
  await reject('omit on reopen')
  await reject('partial on reopen', { repository: 'elm' })
  await reject('changed depth', nested({ depth: 8 }))
  await reject('changed branch', nested({ branch: 'dev' }))
  await reject('changed repository', { ...original, repository: 'oak' })
  await reject('extra on reopen', { ...original, extra: 0 })
  await test('independent store', () => run(function* () {
    const host = yield* start(b, other, structuredClone(other))
    yield* fresh(host, 'r1', 'abc', other)
  }))
  await test('reordered reopen and replay', () => run(function* () {
    const host = yield* start(a, original, { options: { depth: 7, branch: 'trunk' }, repository: 'elm' })
    assert.equal(yield* call(host, 'r1', 'abc'), first)
    yield* fresh(host, 'r3', 'ghi', original)
  }))
  for (const id of ['p1', 'p2']) await test(`argument-free ${id}`, () => run(function* () {
    const host = yield* start(plain, {})
    yield* fresh(host, id, 'xyz', {})
  }))
  if (failures.length) throw new AggregateError(failures, failures.map(e => e.message).join('; '))
}
