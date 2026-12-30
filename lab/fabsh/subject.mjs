// Tests in the temporary subdirectory import this controlled copy by package
// name. Only the parent directory can resolve the actual installed tarball.
import * as actual from '../reader.ts'
import { controls } from './controls.mjs'
import { repeats } from './repeats.mjs'
import { controls as integration } from './integration.mjs'

export const cases = {
  ...controls, ...repeats,
  ...Object.fromEntries(Object.entries(integration).map(([key, value]) => [`consumer-${key}`, value])),
}
const name = process.env.READER_CASE
const api = name && name !== 'installed' ? cases[name](actual) : actual
// These variants change only read and hint. Route faults have their own challenge.
export const parseRoute = actual.parseRoute
export let calls = 0
export function read(...args) {
  calls++
  return api.read(...args)
}
export function hint(...args) {
  calls++
  return api.hint(...args)
}
