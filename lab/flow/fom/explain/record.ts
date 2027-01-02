import type * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import { compile, run, type Catalog, type Checkpoint, type Endpoint, type IO, type Occurrence } from '../fom.ts'
import type { SourceFile } from '../name-error.ts'

type Outcome =
  | { kind: 'waiting' } | { kind: 'retry' } | { kind: 'success' }
  | { kind: 'refusal', tag: string, handler: Diagnostic.Location }
  | { kind: 'undelivered', ending: string }
type Call = { id: string, notebook: string, target: Endpoint, location: Diagnostic.Location, outcome: Outcome }
export type View = { occurrence: string, calls: Call[] }

// The private checkpoint and the public view commit in the same write.
type Entry = { file: SourceFile, checkpoint: Checkpoint, view: View }

export function inspect(id: string, reader: Pick<IO, 'load'>): View | undefined {
  const entry = reader.load(id) as Entry | undefined
  return entry?.view?.occurrence === id ? structuredClone(entry.view) : undefined
}

export async function record({ path, text }: SourceFile, catalog: Catalog, event: Occurrence, io: IO) {
  const file = { path, text }
  const definition = compile(text, catalog, file)
  let view: View = { occurrence: event.id, calls: [] }

  function project(checkpoint: Checkpoint) {
    const last = view.calls.at(-1)
    if (checkpoint.kind === 'done') {
      if (!last) throw new Error('Missing terminal call')
      last.outcome = { kind: 'success' }
      return
    }
    const { id, notebook, target } = checkpoint.request
    if (checkpoint.kind === 'undelivered') {
      if (last?.id !== id || last.notebook !== notebook) throw Error('Missing refused call')
      last.outcome = { kind: 'undelivered', ending: checkpoint.ending }
      return
    }
    const outcome = { kind: checkpoint.kind }
    if (last?.id === id) {
      last.outcome = outcome
      return
    }
    // A new request commits the preceding answer. Only a caught refusal
    // enters the handler chain, even if both paths call the same endpoint.
    const handler = definition.chain.handlers.find(({ chain }) =>
      chain.steps.some(step => step.kind === 'call' && step.id === checkpoint.site))
    const site = (handler?.chain ?? definition.chain).steps.find(step =>
      step.kind === 'call' && step.id === checkpoint.site)
    if (site?.kind !== 'call' || !site.location) throw new Error('Missing call location')
    if (handler) {
      if (!last || !handler.location) throw new Error('Missing refusal or handler location')
      last.outcome = { kind: 'refusal', tag: handler.source.tag, handler: handler.location }
    } else if (last) last.outcome = { kind: 'success' }
    view.calls.push({ id, notebook, target, location: site.location, outcome })
  }

  return run(definition, event, {
    identify: name => io.identify(name),
    mapped: value => io.mapped(value),
    recipientEnded: alias => io.recipientEnded?.(alias),
    report: message => io.report?.(message),
    readOutput: async (binding, output) => io.readOutput?.(binding, output),
    send: request => io.send(request),
    lookup: request => io.lookup(request),
    // Access may change while loading the checkpoint. Ask only at lookup time.
    lookupOriginal: async request => io.lookupOriginal?.(request) ?? { kind: 'unknown' },
    load(id) {
      const entry = io.load(id) as Entry | undefined
      if (!entry) return
      if (entry.view?.occurrence !== id) throw new Error('Wrong or unrecorded occurrence')
      if (entry.file.path !== path || entry.file.text !== text) throw new Error('Occurrence source changed')
      view = structuredClone(entry.view)
      return entry.checkpoint
    },
    save(id, value) {
      const checkpoint = value as Checkpoint
      project(checkpoint)
      io.save(id, { file, checkpoint, view: structuredClone(view) } satisfies Entry)
    },
  })
}
