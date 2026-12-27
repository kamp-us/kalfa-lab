import { Context, Effect, type Schema } from "effect"
import { type Announce, Location, Read, Write } from "./context.js"

// Each registration carries the error and service types of its deferred Effect.
// All registrations go into the same private list for this construction.
declare const initializer: unique symbol
export interface Registration<E, R> {
  readonly [initializer]: Effect.Effect<void, E, R>
}
type AnyRegistration = Registration<unknown, unknown>
export type Construction = Location | AnyRegistration
export type Job<T> = Extract<T, AnyRegistration>[typeof initializer]
const registry = <T extends Construction>() =>
  Context.Service<T, (job: Job<T>) => void>("@kalfa/program/Initializers")

export const addInitializer = <E, R>(body: Effect.Effect<void, E, R> &
  ([Extract<R, Construction | Announce>] extends [never] ? unknown : never)) =>
  Effect.map(registry<Registration<E, R>>(), register => register(body))

export const prepare = <H, T extends Construction>(build: () => Effect.Effect<H, never, T>) =>
  Effect.gen(function* () {
    const jobs: Job<T>[] = []
    const context = Context.make(Location, { path: [], used: new Set<string>() }).pipe(
      Context.add(registry<T>(), job => { jobs.push(job) }),
    )
    const handlers = yield* Effect.setContext(Effect.suspend(build), context)
    Object.freeze(jobs)
    const create = Effect.gen(function* () {
      const cells: Record<string, Schema.Json> = {}
      const state = Context.make(Read, key => cells[key]).pipe(
        Context.add(Write, (key, value) => { cells[key] = value }),
      )
      yield* Effect.provideContext(Effect.all(jobs, { concurrency: 1, discard: true }), state)
      return { _tag: "init_ok", cells } as const
    })
    return { handlers, create: jobs.length ? create : undefined }
  })
