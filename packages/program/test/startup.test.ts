import assert from 'node:assert/strict'
import test from 'node:test'
import { Effect, Schema as S } from 'effect'
import { memoryJournal } from '@kampus/tea/mem'
import { Program } from '@kalfa/program'
import { open } from '@kalfa/program/lab'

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
  await run(open(bare,live,journal))
  await run(open(bare,live,journal,{}))
  assert.deepEqual(seen,[{},{}])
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
