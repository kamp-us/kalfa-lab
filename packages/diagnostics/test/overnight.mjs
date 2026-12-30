// These are caller examples, not errors from the compiler. The packed tests and
// the interactive demo use the same declarations and the same typed failures.
import { Schema } from 'effect'
import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'

const missing = Diagnostic.make('fabsh/unknown-name', { explain: 'The script never named this value.' })
export const unavailable = Diagnostic.make('fabsh/unavailable-value', {
  explain: 'A refused call has no success value.',
  relatedLocations: Schema.Struct({
    declaration: Diagnostic.RelatedLocation,
    errorHandler: Diagnostic.RelatedLocation,
  }),
})
export const use = { _tag: 'repo', path: 'overnight.fab', line: 11 }

export class UnknownName extends Schema.TaggedError()('UnknownName', { name: Schema.String }) {
  get diagnostic() {
    return Diagnostic.carry(missing, {
      message: `Unknown name ${this.name}`, location: use, hint: 'Check the name against the script.',
    })
  }
}

export class UnavailableValue extends Schema.TaggedError()('UnavailableValue', { name: Schema.String }) {
  get diagnostic() {
    return Diagnostic.carry(unavailable, {
      message: `Unknown name ${this.name}`, location: use, hint: 'Use .reason from the refusal.',
      relatedLocations: {
        declaration: { location: { ...use, line: 8 }, message: 'Named on success.' },
        errorHandler: { location: { ...use, line: 10 }, message: 'Repair refused.' },
      },
    })
  }
}

export const unhandled = Diagnostic.make('fabsh/unhandled-error', {
  explain: 'Every declared error needs a handler in an event chain.',
  relatedLocations: Schema.Struct({ sources: Schema.NonEmptyArray(Diagnostic.RelatedLocation) }),
})

export function missingHandler(verifyCanRefuse) {
  const sources = [{ location: { ...use, line: 7 }, message: 'Repair may refuse.' }]
  if (verifyCanRefuse) sources.push({ location: { ...use, line: 8 }, message: 'Verify may refuse.' })
  return {
    severity: 'error', message: 'NeedsDecision has no handler.', hint: 'Add a handler.',
    location: { ...use, line: 6 }, relatedLocations: { sources },
  }
}
