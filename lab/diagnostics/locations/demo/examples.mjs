import { Cause, Effect, Exit, Schema } from 'effect'
import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import * as Diagnostics from '@kalfa/diagnostics/Diagnostics'
import * as TestDiagnostics from '@kalfa/diagnostics/TestDiagnostics'
import { handle } from './command.ts'
import { UnknownName, UnavailableValue, missingHandler, unavailable, unhandled } from './overnight.mjs'

// Illustrations, not compiler inputs. Check line numbers against the actual reports in examples.test.mjs.
const start = `from . use feedback, repair, checks

feedback as pr
repair as repair
checks as verifier
on @pr#commented (
  $comment -> @repair:propose`
const verify = '           -> @verifier:verify'
const refusal = `  on NeedsDecision (
    -> { commentId: $comment.id, reason: $proposal.patch }
    -> @pr:flag
  )
)`

export const scripts = [
  `${start}
  $proposal -> { patch: $proposal.patch, comment: .comment } -> @verifier:verify

${refusal}`,
  `${start}
${verify}

${refusal}`,
  `${start}
${verify}
)`,
]

function submit(index, changed) {
  if (index === 2) return Diagnostics.report(unhandled, missingHandler(!changed))
  if (index === 1) return handle(new UnknownName({ name: '$proposal' }))

  const failure = new UnavailableValue({ name: '$proposal' })
  if (!changed) return handle(failure)

  // Leave the script untouched. Break only the caller's report.
  const { location, message, hint, relatedLocations } = failure.diagnostic.fields
  return handle({ diagnostic: Diagnostic.carry(unavailable, {
    location, message, hint, relatedLocations: { declaration: relatedLocations.declaration },
  }) })
}

export function run(index, changed = false) {
  const attempt = Effect.gen(function* () {
    const result = yield* Effect.exit(submit(index, changed))
    if (Exit.isFailure(result)) {
      const omittedHandler = index === 0 && changed
      if (!omittedHandler || !Exit.hasDies(result) || !Schema.isSchemaError(Cause.squash(result.cause))) {
        return yield* Effect.failCause(result.cause)
      }
    }
    return { rejected: Exit.isFailure(result), reports: yield* TestDiagnostics.reported }
  })
  return Effect.runSync(Effect.provide(attempt, TestDiagnostics.layer))
}
