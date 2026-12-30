// Copied as compile.ts alongside unchanged copies of the suites, not into the package.
import { compile as actual } from '../flow/compile.ts'
import { controls } from './controls.mjs'
import { extra } from './pair.mjs'

export const variants = { original: f => f, ...controls, ...extra }
const version = variants[process.env.VARIANT ?? 'original'](actual)
export let calls = 0
export const crashes = []
export function compile(source, catalog) {
  calls++
  try {
    return version(source, catalog)
  } catch (error) {
    // Only a plain Error is a refusal. Record other throws before assertions can mask them.
    if (!Error.isError(error) || Object.getPrototypeOf(error) !== Error.prototype) crashes.push(error)
    throw error
  }
}
