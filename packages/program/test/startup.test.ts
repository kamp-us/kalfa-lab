import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect, Schema as S } from 'effect'
import { memoryJournal } from '@kampus/tea/mem'
import { Program } from '@kalfa/program'
import { open, type Startup } from '@kalfa/program/lab'

const bare = Program.make('Tool', {args:{},operations:{},outputs:{},events:{}})
const configured = Program.make('Tool', {
  args:{repository:S.NonEmptyString},operations:{},outputs:{repository:S.String},events:{},
})
const setup = configured.implement(({args}) => Effect.succeed({
  operations:{}, outputs:{repository:Effect.succeed(args.repository)},
}))
const fresh = () => memoryJournal({fenced:true})
const run = <A,E>(action: Effect.Effect<A,E,import('effect').Scope.Scope>) => Effect.runPromise(Effect.scoped(action))

test('an empty declaration does not admit an undeclared configuration', async () => {
  const journal = fresh()
  const seen: unknown[] = []
  const live = bare.implement(({args}) => {
    seen.push(args)
    return Effect.succeed({operations:{},outputs:{}})
  })
  for (const attempt of [
    // @ts-expect-error missing repository
    open(configured, setup, journal),
    // @ts-expect-error this Program has no arguments
    open(bare, live, journal, {repository:'wrong'}),
    // @ts-expect-error a boolean isn't an argument record
    open(bare, live, journal, false),
    // @ts-expect-error neither is an array
    open(bare, live, journal, []),
  ]) await assert.rejects(run(attempt))
  assert.deepEqual(seen,[])
  const log = await journal.read(JSON.stringify(['Tool','log']),0)
  assert.equal(log._tag,'read')
  assert.deepEqual(log.entries,[])
  const reopen = (...args: Startup<typeof bare>) => run(open(bare,live,journal,...args))
  await reopen()
  await reopen({})
  assert.deepEqual(seen,[{},{}])
})

test('optional keys stay optional at launch and inside setup, even with a decoded type', async () => {
  const tool = Program.make('Options', {
    args:{revision:S.optionalKey(S.NumberFromString)}, operations:{},outputs:{},events:{},
  })
  const seen: unknown[] = []
  const live = tool.implement(({args}) => {
    // @ts-expect-error a missing key cannot be used as a number
    const required: number = args.revision
    const revision: number | undefined = args.revision
    seen.push([Object.hasOwn(args,'revision'),revision])
    return Effect.succeed({operations:{},outputs:{}})
  })
  const journal = fresh()
  const reopen = (...args: Startup<typeof tool>) => run(open(tool,live,journal,...args))
  await reopen()
  await reopen({})
  await assert.rejects(run(open(tool,live,journal,{revision:5})), /Startup arguments changed/)
  await run(open(tool,live,fresh(),{revision:5}))
  // @ts-expect-error callers supply the decoded type, not the stored string
  await assert.rejects(run(open(tool,live,fresh(),{revision:'5'})))
  assert.deepEqual(seen,[[false,undefined],[false,undefined],[true,5]])
})

test('an optional flag does not make the required flags optional', async () => {
  const mixed = Program.make('Review', {
    args:{repo:S.String, branch:S.optionalKey(S.String)}, operations:{},outputs:{},events:{},
  })
  const seen: string[] = []
  const live = mixed.implement(({args}) => {
    seen.push(`${args.repo}:${args.branch ?? 'default'}`)
    return Effect.succeed({operations:{},outputs:{}})
  })
  // @ts-expect-error repo is required even when branch is omitted
  await assert.rejects(run(open(mixed,live,fresh())))
  // @ts-expect-error explicitly passing undefined must not erase required fields
  await assert.rejects(run(open(mixed,live,fresh(),undefined)))
  // @ts-expect-error supplying only branch does not satisfy repo
  await assert.rejects(run(open(mixed,live,fresh(),{branch:'main'})))
  await run(open(mixed,live,fresh(),{repo:'studio'}))
  await run(open(mixed,live,fresh(),{repo:'studio',branch:'main'}))
  assert.deepEqual(seen,['studio:default','studio:main'])
})

test('removing or adding a required argument cannot repurpose an existing notebook', async () => {
  const one = fresh(), two = fresh()
  const repository = 'studio/ink'
  const plain = bare.implement(() => Effect.succeed({operations:{},outputs:{}}))
  const read = (journal: ReturnType<typeof fresh>) => run(Effect.flatMap(
    open(configured,setup,journal,{repository}), host => host.client().outputs.repository))
  assert.equal(await read(one), repository)
  await assert.rejects(run(open(bare,plain,one)), /Startup arguments changed/)
  assert.equal(await read(one), repository)
  await run(open(bare,plain,two))
  await assert.rejects(read(two), /Startup arguments changed/)
  await run(open(bare,plain,two))
})
