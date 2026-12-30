// Copied beside the unchanged suites as study.ts only inside the disposable challenge.
import { inspect as actual } from '../study.ts'
import { controls } from './controls.mjs'

import { firstSibling } from './siblings.mjs'

export const versions = { original: f => f, ...controls, firstSibling }
const chosen = versions[process.env.WATCH_VARIANT ?? 'original'](actual)
export const calls = { inspect: 0, run: 0 }
export const crashes = []

function count(kind, invoke) {
  calls[kind]++
  try {
    return invoke()
  } catch (error) {
    // Contract refusals are plain Errors. Catch crashes even inside assert.throws.
    if (!Error.isError(error) || Object.getPrototypeOf(error) !== Error.prototype) crashes.push(error)
    throw error
  }
}

export function inspect(...args) {
  const result = count('inspect', () => chosen(...args))
  return { uses: result.uses, run: (...args) => count('run', () => result.run(...args)) }
}
