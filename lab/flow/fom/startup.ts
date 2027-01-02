import { carry, make } from '@kalfa/diagnostics/Diagnostic'
import type { Line } from '@kalfa/fabsh'
import { Schema, SchemaAST } from 'effect'
import { location, UnknownName, type SourceFile } from './name-error.ts'

type Parameter = Extract<Line, { _tag: 'args' }>['items'][number]
export type StartupValues = Readonly<Record<string, unknown>>
type Codec = Schema.Codec<unknown, unknown>
function optionalKey(schema: Codec): schema is Schema.optionalKey<Codec> {
  return SchemaAST.isOptional(schema.ast) && 'schema' in schema && Schema.isSchema(schema.schema)
}

// requiredKey returns the wrapped schema, not refinements added to the
// wrapper. Preserve those checks, and the identity of each inferred codec.
const requiredFields = new WeakMap<Codec, Codec>()
function requiredField(schema: Codec): Codec {
  if (!optionalKey(schema)) return schema
  const cached = requiredFields.get(schema)
  if (cached) return cached
  const inner = Schema.requiredKey(schema)
  const checks = schema.ast.checks?.slice(inner.ast.checks?.length ?? 0)
  const required = checks?.length ? inner.check(checks[0]!, ...checks.slice(1)) : inner
  requiredFields.set(schema,required)
  return required
}

const invalid = make('fabsh/script-argument', {
  explain: 'Each named script argument takes its type from the fields that receive it.',
})

// The argument can pass through intermediate maps before a call tells us
// which schema the receiver requires. Keep the location of the original read.
export class StartupRead {
  readonly field: string
  readonly expect: (schema: Codec) => void
  constructor(field: string, expect: (schema: Codec) => void) {
    this.field = field
    this.expect = expect
  }
}

export class Parameters {
  private readonly file: SourceFile
  private readonly names = new Map<string, number>()
  private readonly inferred = new Map<string, Codec>()

  constructor(file: SourceFile, items: readonly Parameter[]) {
    this.file = file
    for (const {name, type, default: fallback} of items) {
      const key = name.text
      if (type || fallback) this.reject(name.range.start, `Unsupported declaration for --${key}`,
        'Declare a bare flag. The Lab infers its type and requires the caller to supply it.')
      if (this.names.has(key)) this.reject(name.range.start, `Duplicate argument --${key}`, 'Declare each argument once.')
      this.names.set(key, name.range.start)
    }
  }

  private reject(offset: number, message: string, hint: string): never {
    const diagnostic = carry(invalid, { message, hint, location:location(this.file,offset) })
    throw Object.assign(Error(message), {diagnostic})
  }

  has(name: string) { return this.names.has(name) }

  read(field: string, offset: number) {
    if (!this.has(field)) throw new UnknownName({ alias:field, location:location(this.file,offset),
      hint:`Script arguments: ${[...this.names.keys()].map(key => '$' + key).join(', ') || '(none)'}.` })
    return new StartupRead(field, schema => {
      // A bare public flag is required even if the child allows omission.
      const required = requiredField(schema)
      if (SchemaAST.isOptional(required.ast)) this.reject(offset, `Cannot infer a required --${field}`,
        'Use a required field or an optional key with a known inner schema.')
      const prior = this.inferred.get(field)
      if (prior && prior !== required) this.reject(offset, `Conflicting schemas for $${field}`,
        'Use the same declared field schema at every destination or supply separate arguments.')
      this.inferred.set(field, required)
    })
  }

  fields(): Readonly<Record<string, Codec>> {
    for (const [key,offset] of this.names) {
      if (!this.inferred.has(key)) this.reject(offset, `Cannot infer --${key}`,
        `Pass $${key} to a Program start or to a field of an operation.`)
    }
    return Object.fromEntries(this.inferred)
  }
}

// All uses in an instance read the same validated, encoded snapshot. Never
// lend mutable decoded objects to another child, handler or invocation.
export function startupSnapshot(fields: Readonly<Record<string, Codec>>, args: StartupValues) {
  if (Object.keys(fields).length === 0 && Object.keys(args).length) throw Error('This script takes no startup arguments')
  const codec = Schema.toCodecJson(Schema.Struct(fields))
  const strict = {onExcessProperty:'error'} as const
  const wire = structuredClone(Schema.encodeUnknownSync(codec, strict)(args))
  const decode = Schema.decodeUnknownSync(codec, strict)
  return { encoded: () => structuredClone(wire), values: () => decode(structuredClone(wire)) }
}
