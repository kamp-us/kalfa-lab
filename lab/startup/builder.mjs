import assert from 'node:assert/strict'
import { Program } from '@kalfa/program'
import { memoryJournal } from '@kampus/tea/mem'
import { Effect, Schema as S } from 'effect'

export async function check(open) {
  const spec = {
    args: { repository: S.NonEmptyString, options: S.Struct({ branch: S.NonEmptyString, depth: S.Int }) },
    operations: { check: { input: S.Struct({ commit: S.String }), success: S.String, error: S.Never } },
    outputs: {}, events: {}
  }
  const review = Program.make('Review', spec)
  const plain = Program.make('Plain', { ...spec, args: {} })
  const memory = () => memoryJournal({ fenced: true })
  const store = memory(), legacy = memory(), setups = [], failures = []
  let runs = 0
  const reply = (args, commit, n) => JSON.stringify([args.repository, args.options?.branch, args.options?.depth, commit, n])
  const implement = program => program.implement(({ args }) => {
    setups.push(structuredClone(args))
    return Effect.succeed({ outputs: {}, operations: {
      check: ({ commit }) => Effect.succeed(reply(args, commit, ++runs))
    } })
  })
  const live = implement(review), bare = implement(plain)
  const session = (journal, inputs, body) => Effect.runPromise(Effect.scoped(Effect.gen(function* () {
    const host = yield* (journal === legacy ? open(plain, bare, journal) : open(review, live, journal, ...inputs))
    if (body) yield* body(host)
  })))
  async function record(label, test) {
    try { await test() } catch (cause) { failures.push(new Error(label, { cause })) }
  }
  const reject = (label, ...inputs) => record(label, async () => {
    const before = setups.length
    let opened = false
    await session(store, inputs, function* () { opened = true }).catch(() => {})
    assert.equal(setups.length, before, 'setup reached')
    assert.equal(opened, false, 'open succeeded')
  })
  const accept = (label, journal, inputs, expected, calls, mutate) => record(label, () => {
    const before = setups.length
    return session(journal, inputs, function* (host) {
      assert.deepEqual(setups.slice(before), [expected])
      for (const [id, commit, replay] of calls) {
        const next = replay ?? runs + 1
        const result = yield* host.client(id).operations.check({ commit })
        assert.equal(result, reply(expected, commit, next))
        if (id === 'one') mutate?.()
      }
    })
  })

  const repository = 'studio/ink', options = { branch: 'stable', depth: 7 }
  const original = { repository, options }
  const reordered = () => ({ options: { depth: 7, branch: 'stable' }, repository })
  const other = { repository: 'tools/pen', options: { branch: 'dev', depth: 3 } }
  await reject('omitted')
  await reject('empty', {})
  await reject('missing options', { repository })
  await reject('missing repository', { options })
  await reject('missing depth', { repository, options: { branch: 'stable' } })
  await reject('wrong depth', { repository, options: { ...options, depth: '7' } })
  await reject('empty branch', { repository, options: { ...options, branch: '' } })
  await reject('empty repository', { repository: '', options })
  await reject('extra', { ...original, debug: true })
  await reject('nested extra', { repository, options: { ...options, debug: true } })

  const caller = structuredClone(original)
  const first = ['one', 'a1', 1]
  await accept('start', store, [caller], original, [['one', 'a1'], ['two', 'b2']], () => {
    caller.repository = 'changed'
    caller.options.depth = 99
  })
  await accept('reordered replay', store, [reordered()], original, [first, ['three', 'c3']])
  await reject('reopen omitted')
  await reject('reopen incomplete', { repository })
  await reject('different repository', { ...original, repository: other.repository })
  await reject('different depth', { repository, options: { ...options, depth: 8 } })
  await reject('different branch', { repository, options: { ...options, branch: 'dev' } })
  await accept('independent', memory(), [structuredClone(other)], other, [['one', 'a1'], ['two', 'b2']])
  await accept('unchanged after failures', store, [structuredClone(original)], original, [first, ['four', 'd4']])
  await accept('legacy', legacy, [], {}, [['one', 'a1']])
  await accept('legacy reopen', legacy, [], {}, [['two', 'b2']])
  if (failures.length) throw new AggregateError(failures, failures.map(e => e.message).join(', '))
}
