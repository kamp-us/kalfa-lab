import { Effect, Result } from 'effect'
import * as TestDiagnostics from '@kalfa/diagnostics/TestDiagnostics'
import { checkScript } from '../overnight.ts'
import { handle } from './command.ts'

function unexpected(): never { throw new Error('Checking a script must not run it') }
const idle = { prepare: unexpected, inspect: unexpected, mapped: unexpected, observe: unexpected, received: unexpected }

// Inspect exactly the failure start() would encounter, without opening a job.
export function check(text: string) {
  try {
    checkScript(text, idle)
    return { kind: 'valid' } as const
  } catch (error) {
    const result = Effect.runSync(handle(error).pipe(
      Effect.andThen(TestDiagnostics.reported), Effect.result, Effect.provide(TestDiagnostics.layer),
    ))
    if (Result.isFailure(result)) throw result.failure
    const reports = result.success
    if (reports.length !== 1) throw new Error(`Expected one report, received ${reports.length}`)
    return { kind: 'invalid', report: reports[0]! } as const
  }
}
