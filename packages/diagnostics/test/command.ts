// The command knows neither the author's error classes nor the names of the roles.
import { Effect, Option } from 'effect'
import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import * as Diagnostics from '@kalfa/diagnostics/Diagnostics'

export const handle = (failure: unknown) => Option.match(Diagnostic.fromError(failure), {
  onNone: () => Effect.fail(failure),
  onSome: ({ declared, fields }) => Diagnostics.report(declared, fields),
})

export function relatedEntries(report: Diagnostic.Reported) {
  return Object.entries(report.relatedLocations ?? {}).flatMap(([role, value]) => {
    const entries = 'location' in value ? [value] : value
    return entries.map(entry => ({ role, ...entry }))
  })
}

// Return display rows as data. A terminal would escape these before printing.
export function relatedRows(report: Diagnostic.Reported) {
  return relatedEntries(report).map(({ role, location, message }) => ({
    role, at: Diagnostic.formatLocation(location), message,
  }))
}
