import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import { Schema } from 'effect'

const unknownName = Diagnostic.make('fabsh/unknown-name', {
  explain: 'A field read needs a name already bound on this path.',
})
const unavailableValue = Diagnostic.make('fabsh/unavailable-value', {
  explain: 'When a call fails, its success path does not run.',
  relatedLocations: Schema.Struct({
    declaration: Diagnostic.RelatedLocation,
    errorHandler: Diagnostic.RelatedLocation,
  }),
})

const read = { alias: Schema.String, location: Diagnostic.Location, hint: Schema.String }
export class UnknownName extends Schema.TaggedError<UnknownName>()('UnknownName', read) {
  override get message() { return `Unknown name $${this.alias}` }
  get diagnostic() {
    return Diagnostic.carry(unknownName, { message: this.message, location: this.location, hint: this.hint })
  }
}

export class UnavailableValue extends Schema.TaggedError<UnavailableValue>()('UnavailableValue', {
  ...read, declaration: Diagnostic.Location, errorHandler: Diagnostic.Location,
}) {
  override get message() { return `$${this.alias} is only bound on success, not in this error handler.` }
  get diagnostic() {
    return Diagnostic.carry(unavailableValue, {
      message: this.message, location: this.location, hint: this.hint,
      relatedLocations: {
        declaration: { location: this.declaration, message: `$${this.alias} is bound here on success.` },
        errorHandler: { location: this.errorHandler, message: 'This handler runs when the call fails.' },
      },
    })
  }
}

export type SourceFile = { path: string, text: string }

// Handler padding preserves UTF-16 offsets, but not the original line breaks.
export function location({ path, text }: SourceFile, offset: number): Diagnostic.Location {
  const lines = text.slice(0, offset).split(/\r\n?|\n/)
  return { _tag: 'repo', path, line: lines.length, column: lines.at(-1)!.length + 1 }
}
