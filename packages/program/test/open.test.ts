import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { Deferred, Effect, Exit, Fiber, type Scope } from 'effect'
import { Program } from '@kalfa/program'
import { open } from '@kalfa/program/lab'
import { memoryJournal } from '@kampus/tea/mem'
import { Notes, NotesLive } from './Notes.ts'
import { saveMilk } from './caller.ts'

function run(check: Effect.Effect<void, unknown, Scope.Scope>) {
  return Effect.runPromise(Effect.scoped(check).pipe(Effect.timeout('5 seconds')))
}

test('invalid replacement output neither initializes nor displaces the original writer', () =>
  run(Effect.gen(function* () {
    const journal = memoryJournal({ fenced: true })
    const original = yield* open(Notes, NotesLive, journal)
    assert.equal(yield* saveMilk(original.client()), 7)

    let malformed = false
    let initialized = false
    const invalid = Notes.implement(Effect.fn(function* (env) {
      const h = yield* NotesLive(env)
      yield* Program.addInitializer(Effect.sync(() => { initialized = true }))
      const outputs = { ...h.outputs }
      // Simulate a JS setup returning a value instead of an output Effect.
      malformed = Reflect.set(outputs, 'active', [])
      return { operations: h.operations, outputs }
    }))
    const attempt = yield* Effect.exit(Effect.scoped(open(Notes, invalid, journal)))
    assert.ok(malformed)
    assert.ok(Exit.isFailure(attempt))
    assert.equal(initialized, false)
    assert.equal(yield* saveMilk(original.client()), 8)
    assert.deepEqual(yield* original.client().outputs.active, [
      { id: 7, text: 'milk' }, { id: 8, text: 'milk' },
    ])
  })))

test('open stays pending until the initializer completes', () =>
  run(Effect.gen(function* () {
    const entered = yield* Deferred.make<void>()
    const release = yield* Deferred.make<void>()
    const gated = Notes.implement(Effect.fn(function* (env) {
      const h = yield* NotesLive(env)
      yield* Program.addInitializer(Effect.gen(function* () {
        yield* Deferred.succeed(entered, undefined)
        yield* Deferred.await(release)
      }))
      return h
    }))
    const opening = yield* Effect.forkChild(open(Notes, gated, memoryJournal({ fenced: true })))
    yield* Deferred.await(entered)
    yield* Effect.promise(() => setImmediate())
    const beforeRelease = opening.pollUnsafe()
    yield* Deferred.succeed(release, undefined)
    assert.equal(beforeRelease, undefined)
    const host = yield* Fiber.join(opening)
    assert.equal(yield* saveMilk(host.client()), 7)
  })))

test('an inherited output getter works and is read only once', () =>
  run(Effect.gen(function* () {
    let reads = 0
    const setup = Notes.implement(Effect.fn(function* (env) {
      const h = yield* NotesLive(env)
      class Outputs {
        get active() { reads++; return h.outputs.active }
      }
      return { operations: h.operations, outputs: new Outputs() }
    }))
    const host = yield* open(Notes, setup, memoryJournal({ fenced: true }))
    const client = host.client()
    assert.deepEqual(yield* client.outputs.active, [])
    assert.equal(yield* saveMilk(client), 7)
    assert.deepEqual(yield* client.outputs.active, [{ id: 7, text: 'milk' }])
    assert.equal(reads, 1)
  })))

test('dispatch uses the save function checked before initialization', () =>
  run(Effect.gen(function* () {
    let switched = false
    const changing = Notes.implement(Effect.fn(function* (env) {
      const h = yield* NotesLive(env)
      const replacement = () => h.operations.save({ text: 'replacement' })
      yield* Program.addInitializer(Effect.sync(() => { switched = true }))
      return {
        operations: { get save() { return switched ? replacement : h.operations.save } },
        outputs: h.outputs,
      }
    }))
    const host = yield* open(Notes, changing, memoryJournal({ fenced: true }))
    assert.ok(switched)
    const client = host.client()
    assert.equal(yield* saveMilk(client), 7)
    assert.deepEqual(yield* client.outputs.active, [{ id: 7, text: 'milk' }])
  })))
