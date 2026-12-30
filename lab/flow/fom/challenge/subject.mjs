// In the disposable consumer only, the unedited tests import this as ./fom.ts.
import * as subject from './challenge.mjs'

export const calls = { compile: 0, run: 0 }
export const crashes = []
export function compile(...args) {
  calls.compile++
  try {
    return subject.compile(...args)
  } catch (error) {
    // Don't let assert.throws turn a compiler bug into a successful refusal.
    if (!Error.isError(error) || Object.getPrototypeOf(error) !== Error.prototype) crashes.push(error)
    throw error
  }
}
export function run(...args) {
  calls.run++
  return subject.run(...args)
}
