import { Effect } from "effect"
import type { Reader } from "./Brief.ts"

export type Bind = (left: Reader, right: Reader) => readonly [Reader, Reader]
const copy = (read: Reader) => Effect.map(read, rows => rows.map(row => ({ ...row })))

const shared: Bind = (left, right) => {
  const cache = new Map<number, Effect.Success<Reader>>()
  const cached = (read: Reader) => Effect.map(read, rows => {
    if (!cache.has(rows.length)) cache.set(rows.length, rows)
    return cache.get(rows.length)!
  })
  return [cached(left), cached(right)]
}

const extra: Bind = (left, right) => [Effect.andThen(right, left), Effect.andThen(left, right)]
const copied: Bind = (left, right) => [copy(left), copy(right)]

// Expected first disagreement with the independent scan plan. An empty object means no detection.
export const controls = [
  { name: "extra read", bind: extra, initial: { visits: "one/c1" }, extended: { visits: "one/c1" } },
  { name: "shared cache", bind: shared, initial: {}, extended: { reports: "two/c3" } },
  { name: "copied rows", bind: copied, initial: {}, extended: {} },
]
