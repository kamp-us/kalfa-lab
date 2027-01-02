import { read, type AST } from '@kalfa/fabsh'
import { carry, make } from '@kalfa/diagnostics/Diagnostic'
import { compileHandler, wrongParameters } from './compile.ts'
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

type Start = Extract<AST.Node, { _tag: 'start' }>

const invalidScript = make('fabsh/invalid-script', {
  explain: 'The script must be complete before any Program can start.',
})
function rejectSyntax(file: SourceFile, offset: number, message: string,
  hint = 'Check this statement before starting the script.', reason: typeof invalidScript | typeof wrongParameters = invalidScript): never {
  const diagnostic = carry(reason, { message, location: location(file, offset), hint })
  throw Object.assign(Error(message), { diagnostic })
}

// Both entry points consume the same reading, including faults in the body.
export function readHeader(file: SourceFile) {
  const { nodes, faults } = read(file.text, 'script', { path: file.path })
  const fault = faults[0]
  if (fault) {
    const { code, explanation, range, hint } = fault
    if (code === 'invalid-question') rejectQuestion(file, range.start, explanation, hint ?? 'Use a separate handler for the question.')
    if (code === 'input-flags') rejectSyntax(file, range.start, explanation,
      'Write each input as --name before the operation body.', wrongParameters)
    rejectSyntax(file, range.start, explanation, hint ?? (fault.expected && `Expected ${fault.expected} here.`))
  }
  const boundary = nodes.findIndex(node => !['imports', 'requirement', 'args', 'start'].includes(node._tag))
  if (boundary < 0) rejectSyntax(file, file.text.length, 'Expected an on handler or operation')
  const imports = new Map<string, number>()
  const starts: Start[] = []
  let parameters: Extract<AST.Node, { _tag: 'args' }>['items'] | undefined
  const requirements: string[] = []
  for (const node of nodes.slice(0, boundary)) {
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
  const body = nodes.slice(boundary)
  const late = body.find(node => node._tag === 'start')
  if (late) rejectSyntax(file, late.range.start, 'A Program start comes after the script body has begun.',
    'Put Program starts before operations, events and the first on handler.')
  const operation = body.find(node => node._tag === 'operation')
  if (operation && body.length !== 1) {
    if (operation !== body[0]) rejectSyntax(file, operation.range.start,
      'An operation must be the only declaration after the starts',
      'Move the grouped operation into its own script.')
    const extra = body[1]!
    const keyword = extra._tag === 'handler' || extra._tag === 'question' ? 'on' : extra._tag
    rejectSyntax(file, extra.range.start, `Unexpected ${keyword} after operation`,
      'Keep the grouped operation in a script of its own.')
  }
  return { file, imports, starts, requirements, parameters: parameters ?? [], body }
}

export function readJob(file: SourceFile) {
  const header = readHeader(file)
  if (header.body[0]?._tag === 'operation') return {kind:'operation' as const, ...header}
  return {kind:'handlers' as const, ...readScript(file,header)}
}

export function readScript(file: SourceFile, parsed = readHeader(file)) {
  const { body, ...header } = parsed
  let forward: AST.ForwardEvent | undefined
  let exposure: AST.ForwardOperation | undefined
  let event: AST.EventDeclaration | undefined
  const handlers: AST.Handler[] = []
  const questions: AST.Question[] = []
  for (const node of body) {
    if (node._tag === 'handler') {
      handlers.push(node)
    } else if (node._tag === 'question') {
      questions.push(node)
    } else if (handlers.length || questions.length) {
      rejectSyntax(file, node.range.start, `Expected on after the previous handler, got ${node._tag}`,
        'Put operations and events before the first on handler.')
    } else if (node._tag === 'forwardOperation') {
      if (exposure) rejectSyntax(file, node.range.start, 'Only one forwarded operation per script')
      exposure = node
    } else if (node._tag === 'forwardEvent' || node._tag === 'eventDeclaration') {
      if (forward || event) rejectSyntax(file, node.range.start, 'Only one public event per script')
      if (node._tag === 'forwardEvent') forward = node
      else event = node
    } else {
      rejectSyntax(file, node.range.start, `Unexpected ${node._tag} in handler script`)
    }
  }
  if (!handlers.length && !questions.length) rejectSyntax(file, file.text.length, 'Expected an on handler')
  return { ...header, forward, event, exposure, handlers, questions }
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
