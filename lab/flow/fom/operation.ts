import { Program } from '@kalfa/program'
import { Effect, Schema } from 'effect'
import { operation } from '../flow.ts'
import { compileOperation } from './compile.ts'
import { linkStarts, openStarts, type Connection, type Start } from './engine.ts'
import { checkAnswer, checkFinalAnswer, runBody, type Catalog, type Request } from './fom.ts'
import type { SourceFile } from './name-error.ts'
import { readHeader } from './script.ts'
import { startupSnapshot, type StartupValues } from './startup.ts'

// As in Program's native message boundary, copy the wire value, not the
// decoded object. This preserves typed values while detaching nested data.
function snapshot(schema: Schema.Codec<unknown, unknown>, input: unknown) {
  const codec = Schema.toCodecJson(schema)
  return Effect.runPromise(Schema.encodeUnknownEffect(codec, { onExcessProperty: 'error' })(input).pipe(
    // Clone as soon as encoding yields a value. A promise turn here would
    // let the caller edit a nested JSON field before we took the copy.
    Effect.flatMap(encoded => {
      const wire = structuredClone(encoded)
      return Schema.decodeUnknownEffect(codec)(structuredClone(wire)).pipe(
        Effect.map(value => ({ wire, value })),
      )
    }),
  ))
}

// The final call supplies the whole reply. Remember how to ask its recipient,
// not a recipe for repeating the chain. The host owns one store per instance.
type WireRequest = Omit<Request, 'input'> & { input: Schema.Json }
type Receipt = { caller: WireRequest, final: WireRequest }
type Receipts = {
  load(id: string): Receipt | undefined
  save(id: string, receipt: Receipt): void
}
const same = Schema.toEquivalence(Schema.Json)
function matches(a: WireRequest, b: WireRequest) {
  return a.id === b.id && a.notebook === b.notebook && a.target[0] === b.target[0] &&
    a.target[1] === b.target[1] && same(a.input, b.input)
}

export function linkOperation(file: SourceFile, programs: Catalog, header = readHeader(file)) {
  if (header.requirements.length) throw Error('Script operations do not accept supplied instances')
  const [node, extra] = header.body
  if (extra || node?._tag !== 'operation') throw Error('Expected a single script operation')
  const parsed = node
  const { resolve, catalog, parameters } = linkStarts(header, programs)
  const { body, declaration } = compileOperation(parsed, catalog, file, parameters)
  const fields = parameters.fields()
  const program = Program.make(file.path, {
    args: fields, events: {}, outputs: {}, operations: { [parsed.operation]: declaration },
  })

  const last = body.chain.steps.at(-1)!
  if (last.kind !== 'call') throw Error('An operation must end with a call')
  const finalSite = last
  function configure(args: StartupValues) {
    const startup = startupSnapshot(fields,args)
    const starts = resolve(startup.values())
    return {
      get encoded() { return startup.encoded() },
      get starts() { return starts() },
      launch<C extends Connection, E, R>(connect: (start: Start) => Effect.Effect<C, E, R>, receipts?: Receipts) {
        return open(starts,startup,connect,receipts)
      },
    }
  }
  function open<C extends Connection, E, R>(starts: () => Start[], startup: ReturnType<typeof startupSnapshot>,
    connect: (start: Start) => Effect.Effect<C, E, R>, receipts?: Receipts) {
    return Effect.gen(function* () {
      const { hosts, calls } = yield* openStarts(starts(), connect)
      const invoke: Connection['invoke'] = async (method, request) => {
        if (request.target[1] !== parsed.operation) throw Error(`Missing operation ${request.target[1]}`)
        const saved = receipts?.load(request.id)
        if (!saved && method === 'lookup') return { kind: 'unknown' }
        const { id, notebook, target: [alias, name] } = request
        let original
        try { original = await snapshot(declaration.input, request.input) }
        catch (cause) { throw Error(`Invalid input for ${parsed.operation}`, {cause}) }
        const caller: WireRequest = { id, notebook, target: [alias, name], input: original.wire }
        if (saved) {
          if (!matches(saved.caller, caller)) return { kind: 'unknown' }
          const { input } = operation(catalog, saved.final.target)
          const value = await Effect.runPromise(Schema.decodeUnknownEffect(Schema.toCodecJson(input))(saved.final.input))
          return checkFinalAnswer(finalSite, await checkAnswer(calls, { ...saved.final, input: value }))
        }
        return runBody(body, caller.id, original.value, {
          ...calls, startup:startup.values, load: () => undefined, save() {}, mapped() {},
          async send(step, site) {
            // A connector may reuse its input object for its own reply. It
            // must not be able to change a later $argument read in this call.
            const {input} = operation(catalog, step.target)
            const copy = await snapshot(input, step.input)
            if (receipts && site === finalSite.id) {
              receipts.save(caller.id, { caller, final: { ...step, input: copy.wire } })
            }
            return calls.send({ ...step, input: copy.value })
          },
        })
      }
      function ended() {
        for (const step of body.chain.steps) {
          if (step.kind !== 'call') continue
          const name = hosts.get(step.operation.binding)?.ended?.()
          if (name) return name
        }
        return undefined
      }
      return { hosts, invoke, ended }
    })
  }
  // Existing argument-free consumers check their starts at link time.
  const plain = header.parameters.length ? undefined : configure({})
  function launch<C extends Connection, E, R>(connect: (start: Start) => Effect.Effect<C, E, R>, receipts?: Receipts) {
    if (!plain) throw Error('Configure script arguments before launching this operation')
    return plain.launch(connect,receipts)
  }
  return { program, configure, launch }
}
