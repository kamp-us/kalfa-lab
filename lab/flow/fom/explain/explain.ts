import { Effect, Schema } from 'effect'
import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import * as Diagnostics from '@kalfa/diagnostics/Diagnostics'
import type { View } from './record.ts'

const waiting = Diagnostic.make('fabsh/unconfirmed-call', {
  explain: 'A saved request does not tell us whether the recipient has answered.',
})
const afterSuccess = Diagnostic.make('fabsh/unconfirmed-after-success', {
  explain: 'The first call succeeded. The flow has no confirmation for its next call.',
  relatedLocations: Schema.Struct({ success: Diagnostic.RelatedLocation }),
})
const afterRefusal = Diagnostic.make('fabsh/unconfirmed-in-handler', {
  explain: 'A declared refusal led to this handler. Its own call still needs an answer.',
  relatedLocations: Schema.Struct({ refusal: Diagnostic.RelatedLocation, handler: Diagnostic.RelatedLocation }),
})
const retry = Diagnostic.make('fabsh/not-accepted', {
  explain: 'The recipient explicitly did not accept the request. This is not a missing reply.',
})

type Call = View['calls'][number]
const name = ({ target }: Call) => `@${target[0]}:${target[1]}`

// Only on explicit inspection. The warning advises against duplicating work;
// neither an ordinary wait nor a handled refusal fails the command.
function advice(view: View) {
  const current = view.calls.at(-1)
  if (!current) return Effect.void
  const { location, outcome } = current
  if (outcome.kind === 'retry') return Diagnostics.report(retry, {
    severity: 'warning', location, message: `${name(current)} was not accepted.`,
    hint: 'Only the original request to the original recipient can be retried.',
  })
  if (outcome.kind !== 'waiting') return Effect.void
  const fields = {
    severity: 'warning' as const, location,
    message: `Waiting for confirmation of ${name(current)}.`,
    hint: 'Check the original request. Starting a new one could repeat the work.',
  }
  const previous = view.calls.at(-2)
  if (previous?.outcome.kind === 'refusal') {
    const { tag, handler } = previous.outcome
    return Diagnostics.report(afterRefusal, { ...fields, relatedLocations: {
      refusal: { location: previous.location, message: `${name(previous)} returned ${tag}.` },
      handler: { location: handler, message: `The flow entered the ${tag} handler.` },
    } })
  }
  if (previous?.outcome.kind === 'success') {
    return Diagnostics.report(afterSuccess, { ...fields, relatedLocations: {
      success: { location: previous.location, message: `${name(previous)} succeeded.` },
    } })
  }
  return Diagnostics.report(waiting, fields)
}

export function explain(view: View) {
  const diagnostics: Diagnostic.Reported[] = []
  Effect.runSync(advice(view).pipe(Effect.provideService(Diagnostics.Diagnostics, {
    report: item => Effect.sync(() => { diagnostics.push(item) }),
  })))
  return { ...view, diagnostics }
}

export function format({ occurrence, calls, diagnostics }: ReturnType<typeof explain>) {
  const lines = [`Draft run ${occurrence}`]
  for (const call of calls) {
    const { outcome } = call
    if (outcome.kind === 'waiting' || outcome.kind === 'retry') continue
    const result = outcome.kind === 'undelivered' ? `was not delivered because the recipient ended with #${outcome.ending}`
      : outcome.kind === 'refusal' ? `returned ${outcome.tag}` : 'succeeded'
    lines.push(`${Diagnostic.formatLocation(call.location)}  ${name(call)} ${result}.`)
    if (outcome.kind === 'refusal') {
      lines.push(`${Diagnostic.formatLocation(outcome.handler)}  Entered the ${outcome.tag} handler.`)
    }
  }
  for (const item of diagnostics) {
    lines.push(`${Diagnostic.formatLocation(item.location)}  ${item.message}`)
    lines.push(`Original recipient: ${calls.at(-1)!.notebook}`, item.hint)
  }
  return lines.join('\n')
}
