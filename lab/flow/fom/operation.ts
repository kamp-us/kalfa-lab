import { Program } from '@kalfa/program'
import { Effect, Schema } from 'effect'
import { compileOperation } from './compile.ts'
import { linkStarts, openStarts, type Connection, type Start } from './engine.ts'
import { runBody, type Catalog } from './fom.ts'
import type { SourceFile } from './name-error.ts'
import { parseOperation } from './parse.ts'
import { readHeader } from './script.ts'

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
        if (!Schema.is(declaration.input)(request.input)) throw Error(`Invalid input for ${parsed.operation}`)
        return runBody(body, request.id, request.input, {
          ...calls, load: () => undefined, save() {}, mapped() {},
        })
      }
      return { invoke }
    })
  }
  return { program, starts, launch }
}
