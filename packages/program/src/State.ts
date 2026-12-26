import { Effect, Schema } from "effect"
import { Location, Read, Write } from "./internal/context.js"
import type { Construction } from "./internal/initializers.js"

export function make<S extends Schema.Codec<unknown, unknown>>(schema: S, initial: NoInfer<S["Type"]>) {
  return Effect.map(Location, ({ path, used }) => {
    const key = JSON.stringify(path)
    if (!path.length || used.has(key)) throw new Error(`Invalid state path: ${key}`)
    used.add(key)
    const codec = Schema.toCodecJson(schema)
    const encode = Schema.encodeSync(codec)
    const decode = Schema.decodeUnknownSync(codec)
    const seed = structuredClone(encode(initial))
    const get = Effect.map(Read, read => {
      const current = read(key)
      return decode(structuredClone(current === undefined ? seed : current))
    })
    const set = (value: S["Type"]) => Effect.map(Write, write => write(key, structuredClone(encode(value))))
    const update = (f: (value: S["Type"]) => S["Type"]) => Effect.flatMap(get, value => set(f(value)))
    return { get, set, update }
  })
}

// A library can build another Struct. Its children inherit the parent's path.
export function Struct<T extends Record<string, Effect.Effect<unknown, never, Construction>>>(shape: T) {
  const fields = Object.entries(shape).map(([name, build]) => [name,
    Effect.updateService(build, Location, s => ({ ...s, path: [...s.path, name] })),
  ] as const)
  return Effect.all(Object.fromEntries(fields), { concurrency: 1 }) as Effect.Effect<
    { [K in keyof T]: Effect.Success<T[K]> }, never, Location | Effect.Services<T[keyof T]>
  >
}
