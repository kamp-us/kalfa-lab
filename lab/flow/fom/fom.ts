import { randomUUID } from 'node:crypto'
import { Schema } from 'effect'
import { errorTag, type IO as FlowIO, type Occurrence, type Outcome, type Request } from '../flow.ts'
import type { Body, Call, Chain, Definition, Step } from './Definition.ts'

export { compile } from './snippet.ts'
export type { Call, Chain, Definition, ErrorHandler as Handler, Slot, Step } from './Definition.ts'
export type { Catalog, Endpoint, Occurrence, Outcome, Request } from '../flow.ts'
export type AnswerReader = Pick<FlowIO, 'identify' | 'lookup'> & {
  lookupOriginal?: FlowIO['lookup']
}
export type IO = FlowIO & AnswerReader & {
  recipientEnded?: (alias: string) => string | undefined
  report?: (message: string) => void
  startup?: () => Readonly<Record<string,unknown>>
  mapped(value: unknown): void
  readOutput?: (binding: string, output: string) => Promise<unknown>
}

// The reader has no send permission. Older hosts can only check the current binding.
export async function checkAnswer(io: AnswerReader, request: Request): Promise<Outcome> {
  if (io.identify(request.target[0]) === request.notebook) return io.lookup(request)
  return io.lookupOriginal?.(request) ?? { kind: 'unknown' }
}

type Values = Record<string, unknown>
type Invocation = { site: string, request: Request, values: Values }
type SavedCall = Invocation & { kind: 'waiting' | 'retry' }
export type Emitted = { id:string, name:string, final:boolean, data:Schema.Json }
export type Checkpoint = SavedCall | { kind: 'done', emission?: Emitted }
  | { kind: 'undelivered', request: Request, ending: string }

// Two independent runs can reach the same site for the same event.
// Only a fresh call gets an identity. All recovery paths use the saved request.
function issue(site: Call, input: unknown, io: Pick<IO, 'identify'>): Request {
  const { binding, operation } = site.operation
  return { id: randomUUID(), target: [binding, operation], notebook: io.identify(binding), input }
}

function restore(site: Call, request: Request): Request {
  // The saved fields have already been decoded. Restore the error class, not its wire format.
  if (!site.directError) return request
  return { ...request, input: site.directError.make(request.input) }
}

export function evaluateMapping(step: Extract<Step, { kind: 'map' }>, values: Values, outputs: Map<string, unknown>, startup?: IO['startup']) {
  const entries: [string, unknown][] = []
  for (const [key, read] of Object.entries(step.fields)) {
    if ('binding' in read) {
      entries.push([key, outputs.get(`${read.binding}.${read.output}`)])
      continue
    }
    const record = (read.source === 'startup' ? startup?.() : values[read.source]) as Record<string, unknown>
    // An omitted optional field must stay absent, not become an explicit undefined.
    if (Object.hasOwn(record, read.field)) entries.push([key, record[read.field]])
  }
  return Object.fromEntries(entries)
}

type BodyIO = Omit<IO, 'send'> & { send(request: Request, site: string): Promise<Outcome> }

async function invoke(io: BodyIO, id: string, state: Invocation, mode: 'fresh' | SavedCall['kind']) {
  const { request } = state
  if (mode === 'waiting') return checkAnswer(io, request)
  if (mode === 'retry' && io.identify(request.target[0]) !== request.notebook) {
    return { kind: 'unknown' } as const
  }
  // Consume any resend permission before sending. Silence is lookup-only.
  io.save(id, { ...state, kind: 'waiting' })
  const answer = await io.send(request, state.site)
  if (answer.kind === 'notAccepted') io.save(id, { ...state, kind: 'retry' })
  return answer
}

export async function run(definition: Definition, occurrence: Occurrence, io: IO): Promise<'done' | 'pending'> {
  const { id, source, data } = occurrence
  if (source[0] !== definition.when[0] || source[1] !== definition.when[1]) return 'done'
  const saved = io.load(id) as Checkpoint | undefined
  if (saved?.kind === 'done') return 'done'
  // The receipt is durable. Reporting may repeat if the room stops before
  // the enclosing event is marked delivered, but the call must not repeat.
  function report({request,ending}: Extract<Checkpoint,{kind:'undelivered'}>) {
    const [alias, operation] = request.target
    io.report?.(`@${alias}:${operation} was not delivered. Its recipient ended with #${ending}.`)
  }
  if (saved?.kind === 'undelivered') {
    report(saved)
    return 'done'
  }
  // A definite refusal is safe to retry only while this same recipient
  // can still accept work. An uncertain call still needs its original
  // lookup, even after the recipient ended.
  function retired(checkpoint?: Checkpoint) {
    if (checkpoint?.kind !== 'retry' || !io.recipientEnded) return false
    const { request } = checkpoint
    const [alias] = request.target
    if (io.identify(alias) !== request.notebook) return false
    const ending = io.recipientEnded(alias)
    if (!ending) return false
    const receipt = {kind:'undelivered', request, ending} satisfies Checkpoint
    io.save(id, receipt)
    report(receipt)
    return true
  }
  if (retired(saved)) return 'done'
  const result = await runBody(definition, id, data, io, saved)
  if (result.kind === 'success') return 'done'
  if (io.recipientEnded && retired(io.load(id) as Checkpoint | undefined)) return 'done'
  return 'pending'
}

// A receipt lookup bypasses execution, so check the same boundary on both paths.
export function checkFinalAnswer<A extends Outcome>(site: Call, answer: A): A {
  if (answer.kind !== 'failure') return answer
  const schema = site.forwardError
  const error = answer.error
  if (typeof schema !== 'function' || !(error instanceof Error) || Object.getPrototypeOf(error) !== schema.prototype ||
      !('_tag' in error) || error._tag !== errorTag(schema)) {
    throw Error(`Unexpected failure from @${site.operation.binding}:${site.operation.operation}`)
  }
  return answer
}

type BodyResult = Exclude<Outcome, { kind: 'notAccepted' }>
export async function runBody(definition: Body, id: string, data: unknown, io: BodyIO, saved?: SavedCall): Promise<BodyResult> {
  const values = saved?.values ?? { [definition.input.id]: data }
  const outputs = new Map<string, unknown>()

  async function execute(chain: Chain, current: unknown, resume?: SavedCall): Promise<BodyResult> {
    for (const step of chain.steps) {
      if (resume && (step.kind !== 'call' || step.id !== resume.site)) continue
      if (step.kind === 'map') {
        for (const read of Object.values(step.fields)) {
          if (!('binding' in read)) continue
          const key = `${read.binding}.${read.output}`
          if (outputs.has(key)) continue
          const value = await io.readOutput?.(read.binding, read.output)
          if (value === undefined) return { kind: 'unknown' }
          outputs.set(key, value)
        }
        current = evaluateMapping(step, values, outputs, io.startup)
        io.mapped(current)
        values[step.output.id] = current
        continue
      }
      if (step.kind === 'emit') {
        // The last event and the completed handler are one durable write.
        // A restart never has to reconstruct the event from a later value.
        const {name,final} = step.event
        const data = Schema.encodeUnknownSync(Schema.toCodecJson(step.schema),{onExcessProperty:'error'})(current)
        io.save(id, {kind:'done',emission:{id:randomUUID(), name, final, data}} satisfies Checkpoint)
        return {kind:'success',value:current}
      }
      const request = resume ? restore(step, resume.request) : issue(step, current, io)
      const answer = await invoke(io, id, { site: step.id, request, values }, resume?.kind ?? 'fresh')
      resume = undefined
      if (answer.kind === 'unknown' || answer.kind === 'notAccepted') return { kind: 'unknown' }
      if (answer.kind === 'failure') {
        if (step.forwardError) return checkFinalAnswer(step, answer)
        const tag = (answer.error as { _tag: string })._tag
        const handler = chain.handlers.find(({ source }) => source.tag === tag && source.sources.includes(step.id))
        if (!handler) throw new Error(`Unhandled ${tag} at ${step.id}`)
        values[handler.input.id] = answer.error
        return execute(handler.chain, answer.error)
      }
      current = answer.value
      values[step.success.id] = current
    }
    if (resume) throw new Error(`Missing saved call ${resume.site}`)
    io.save(id, { kind: 'done' })
    return { kind: 'success', value: current }
  }

  if (saved) {
    const handler = definition.chain.handlers.find(({ chain }) =>
      chain.steps.some(step => step.kind === 'call' && step.id === saved.site))
    return execute(handler?.chain ?? definition.chain, saved.request.input, saved)
  }
  return execute(definition.chain, data)
}
