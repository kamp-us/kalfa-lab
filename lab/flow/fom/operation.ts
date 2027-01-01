import { Program } from '@kalfa/program'
import { Effect, Schema } from 'effect'
import { operation } from '../flow.ts'
import { compileOperation } from './compile.ts'
import { linkStarts, openStarts, type Connection, type Start } from './engine.ts'
import { runBody, type Catalog } from './fom.ts'
import type { SourceFile } from './name-error.ts'
import { parseOperation } from './parse.ts'
import { readHeader } from './script.ts'

// As in Program's native message boundary, copy the wire value, not the
// decoded object. This preserves typed values while detaching nested data.
function snapshot(schema: Schema.Codec<unknown, unknown>, input: unknown) {
  const codec = Schema.toCodecJson(schema)
  return Effect.runPromise(Schema.encodeUnknownEffect(codec, { onExcessProperty: 'error' })(input).pipe(
    Effect.flatMap(encoded => Schema.decodeUnknownEffect(codec)(structuredClone(encoded))),
  ))
}

// The loader supplies only native declarations for this private room.
export function linkOperation(file: SourceFile, programs: Catalog) {
  const header = readHeader(file)
  if (header.requirements.length) throw Error('Script operations do not accept supplied instances')
  const parsed = parseOperation(header.body)
  const { starts, catalog } = linkStarts(header, programs)
  const { body, declaration } = compileOperation(parsed, catalog, file)
  const program = Program.make(file.path, {
    args: {}, events: {}, outputs: {}, operations: { [parsed.operation]: declaration },
  })

  function launch<C extends Connection, E, R>(connect: (start: Start) => Effect.Effect<C, E, R>) {
    return Effect.gen(function* () {
      const { calls } = yield* openStarts(starts, connect)
      const invoke: Connection['invoke'] = async (method, request) => {
        if (request.target[1] !== parsed.operation) throw Error(`Missing operation ${request.target[1]}`)
        // No journal here: never turn an answer lookup into another send.
        if (method !== 'send') return { kind: 'unknown' }
        let original
        try { original = await snapshot(declaration.input, request.input) }
        catch (cause) { throw Error(`Invalid input for ${parsed.operation}`, {cause}) }
        return runBody(body, request.id, original, {
          ...calls, load: () => undefined, save() {}, mapped() {},
          async send(step) {
            // A connector may reuse its input object for its own reply. It
            // must not be able to change a later $argument read in this call.
            const {input} = operation(catalog, step.target)
            return calls.send({...step, input:await snapshot(input, step.input)})
          },
        })
      }
      return { invoke }
    })
  }
  return { program, starts, launch }
}
