import { read, type Line, type Reading } from '@kalfa/fabsh'
import { carry, make } from '@kalfa/diagnostics/Diagnostic'
import { scriptHandlers, reader, type EventName } from './parse.ts'
import { compileHandler } from './compile.ts'
import type { Parameters } from './startup.ts'
import type { Catalog } from '../flow.ts'
import { location, type SourceFile } from './name-error.ts'

const invalidQuestion = make('fabsh/invalid-question', {
  explain: 'A question waits for fresh input to the exact local operation forwarded by this script.',
})

export function rejectQuestion(file: SourceFile, offset: number, message: string, hint: string): never {
  const diagnostic = carry(invalidQuestion, { message, hint, location: location(file, offset) })
  throw Object.assign(Error(message), { diagnostic })
}

type Token = Reading['tokens'][number]
type Start = Extract<Line, { _tag: 'start' }>

// Keep the same fabsh imports, requirements and starts for either body grammar.
export function readHeader(file: SourceFile) {
  const { tokens, nodes, faults } = read(file.text, 'script', { path: file.path })
  let lineStart = true
  // `operations as desk` starts a Program; `operations` alone can begin a
  // declaration whose name is on the next line. Starts require an alias.
  const declarations = new Set(nodes.filter(n => n._tag === 'start' && n.alias).map(n => n.range.start))
  const boundary = tokens.findIndex(token => {
    if (token.kind === 'break') { lineStart = true; return false }
    if (token.kind === 'gap' || token.kind === 'comment') return false
    if (lineStart && !declarations.has(token.range.start) && ['events', 'on', 'operations'].includes(token.raw)) return true
    lineStart = false
    return false
  })
  if (boundary < 0) throw Error('Expected an on handler or operation')
  const first = tokens[boundary]!
  const fault = faults.find(problem => problem.range.start < first.range.start)
  if (fault) throw Error(fault.explanation)
  const imports = new Map<string, number>()
  const starts: Start[] = []
  let parameters: Extract<Line, { _tag: 'args' }>['items'] | undefined
  const requirements: string[] = []
  for (const node of nodes) {
    if (node.range.start >= first.range.start) break
    switch (node._tag) {
      case 'imports':
        if (starts.length) throw Error('Import from . before starting Programs')
        if (node.room.text !== '.') throw Error('Expected a local import')
        for (const { text, range } of node.names) {
          if (imports.has(text)) throw Error(`Duplicate import ${text}`)
          imports.set(text, range.start)
        }
        break
      case 'requirement': requirements.push(node.actor.text); break
      case 'args':
        if (parameters || starts.length) throw Error('Declare args once before starting Programs')
        parameters = node.items
        break
      case 'start': starts.push(node); break
      default: throw Error(`Unexpected ${node._tag} in script header`)
    }
  }
  const names = new Set(requirements)
  if (names.size !== requirements.length) throw Error('Duplicate requirement')
  for (const start of starts) {
    if (!start.alias) throw Error(`Expected an alias for ${start.program.text}`)
    if (names.has(start.alias.text)) throw Error(`Duplicate start ${start.alias.text}`)
    names.add(start.alias.text)
  }
  return { file, imports, starts, requirements, parameters: parameters ?? [], body: tokens.slice(boundary) }
}

// A forwarded operation names an existing @recipient. A grouped operation
// starts with flags or `(` instead. Don't reinterpret a failed parse.
export function readJob(file: SourceFile) {
  const header = readHeader(file)
  if (header.body[0]?.raw === 'operations') {
    const cursor = reader(header.body)
    cursor.want('operations')
    cursor.name()
    if (!cursor.peek()?.startsWith('@')) return {kind:'operation' as const, ...header}
  }
  return {kind:'handlers' as const, ...readScript(file,header)}
}

export function readScript(file: SourceFile, parsed = readHeader(file)) {
  const { body: tokens, ...header } = parsed
  let body = tokens
  let forward: ReturnType<typeof forwarding> | undefined
  let exposure: ReturnType<typeof publicOperation> | undefined
  let event: EventDeclaration | undefined
  // Forwarding lines refer to existing declarations. A grouped operation
  // body is still read by parseOperation, not treated as a forwarding line.
  for (;;) {
    const first = body.find(t => t.kind !== 'break' && t.kind !== 'gap' && t.kind !== 'comment')
    if (first?.raw !== 'events' && first?.raw !== 'operations') break
    body = body.slice(body.indexOf(first))
    const end = body.findIndex(token => token.kind === 'break')
    if (end < 0) throw Error(`Expected a handler after ${first.raw}`)
    const line = body.slice(0,end)
    if (first.raw === 'events') {
      if (forward || event) throw Error('Only one public event per script')
      if (line.some(token => token.raw === '{')) event = eventDeclaration(line)
      else forward = forwarding(line)
    } else {
      if (exposure) throw Error('Only one forwarded operation per script')
      exposure = publicOperation(line)
    }
    body = body.slice(end + 1)
  }
  const routes = scriptHandlers(body, (offset, when) => rejectQuestion(file, offset,
    'A question must be the only action in its handler.',
    `Replace the handler with on @${when.join('#')} -> ? -> @${exposure?.call.target.join(':') ?? 'recipient:operation'}`))
  return { ...header, forward, event, exposure, ...routes }
}

export type EventDeclaration = EventName & { fields: string[] }
function eventDeclaration(line: readonly Token[]): EventDeclaration {
  const cursor = reader(line)
  cursor.want('events')
  const event = cursor.eventName()
  cursor.want('{')
  const fields: string[] = []
  if (cursor.peek() !== '}') for (;;) {
    const field = cursor.name()
    if (fields.includes(field)) throw Error(`Duplicate event field ${field}`)
    fields.push(field)
    if (cursor.peek() !== ',') break
    cursor.take()
  }
  cursor.want('}')
  if (cursor.peek() !== undefined) throw Error('Unexpected text after event declaration')
  return {...event,fields}
}

function publicOperation(line: readonly Token[]) {
  const cursor = reader(line)
  cursor.want('operations')
  const name = cursor.name()
  const call = cursor.call()
  if (cursor.peek() !== undefined) throw Error('Expected operations name @binding:operation')
  return { name, call }
}

function forwarding(line: readonly Token[]) {
  const words = line.filter(t => t.kind !== 'gap' && t.kind !== 'comment')
  const match = /^@([A-Za-z][A-Za-z0-9_]*)#([A-Za-z][A-Za-z0-9_]*)$/.exec(words[2]?.raw ?? '')
  if (words.length !== 3 || !match || words[1]?.raw !== match[2]) throw Error('Expected events name @source#name')
  return {binding:match[1]!, event:match[2]!, offset:words[2]!.range.start}
}

export function checkHandlers(script: ReturnType<typeof readScript>, catalog: Catalog, parameters?: Parameters) {
  return checkedScript(script, catalog, parameters).definitions
}

function checkQuestions(script: ReturnType<typeof readScript>, catalog: Catalog) {
  const local = new Set(script.starts.map(start => start.alias!.text))
  const consumed = new Set(script.handlers.map(handler => handler.when.join('#')))
  const exposed = script.exposure?.call.target
  for (const { when, call, offset } of script.questions) {
    const reject = (message: string, hint: string) => rejectQuestion(script.file, offset, message, hint)
    const [source, event] = when
    const [actor, operation] = call.target
    for (const alias of [source, actor]) {
      if (!local.has(alias) || !Object.hasOwn(catalog, alias)) {
        reject(`Question needs a local Program, not @${alias}.`, 'Use an alias started in this script, not a supplied instance.')
      }
    }
    const key = when.join('#')
    if (!Object.hasOwn(catalog[source]!.events, event)) {
      reject(`Missing event @${key}.`, `Use an event declared by @${source}.`)
    }
    if (consumed.has(key)) {
      reject(`Another handler already consumes @${key}.`, `Keep only one handler for @${key} when it asks a question.`)
    }
    consumed.add(key)
    const target = `@${actor}:${operation}`
    const operations = catalog[actor]!.operations
    if (!Object.hasOwn(operations, operation)) {
      reject(`Missing operation ${target}.`, `Use an operation declared by @${actor} in both the question and operations line.`)
    }
    const input = operations[operation]!.input
    if (!('fields' in input) || !input.fields || !Object.keys(input.fields).length) {
      reject(`${target} needs named input.`, 'Choose an operation with named input fields for the question and forward that operation.')
    }
    if (exposed?.[0] !== actor || exposed[1] !== operation) {
      const declaration = `operations ${script.exposure?.name ?? operation} ${target}`
      reject(`The script does not forward ${target}.`, script.exposure
        ? `To ask ${target}, replace the operations line with ${declaration}`
        : `Before the handlers, add ${declaration}`)
    }
  }
}

export function checkedScript(script: ReturnType<typeof readScript>, catalog: Catalog, parameters?: Parameters) {
  checkQuestions(script, catalog)
  if (script.forward) {
    const {binding, event} = script.forward
    if (!Object.hasOwn(catalog, binding) || !Object.hasOwn(catalog[binding]!.events, event)) {
      throw Error(`Missing event ${binding}#${event}`)
    }
  }
  const definitions = script.handlers.map(handler => compileHandler(handler, catalog, script.file, parameters, script.event))
  const emissions = definitions.flatMap(({chain}) => chain.steps.filter(step => step.kind === 'emit'))
  const emitted = emissions[0]
  if (script.event) {
    const {name,fields} = script.event
    if (!emitted) throw Error(`No emission for #${name}`)
    if (emissions.some(site => fields.some(key => site.schema.fields[key] !== emitted.schema.fields[key]))) {
      throw Error(`Inconsistent event fields for #${name}`)
    }
  }
  return {definitions,emitted}
}
