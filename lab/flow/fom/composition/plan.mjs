import { read } from '@kalfa/fabsh'
import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import { Program } from '@kalfa/program'
import { Schema as S } from 'effect'
import { Notes } from '../../../../examples/notes/whole/Notes.ts'
import { readScript, checkHandlers } from '../script.ts'
import { location } from '../name-error.ts'

const scan = S.Struct({ path: S.String, change: S.String })
const packet = S.Struct({ ...scan.fields, notes: Notes.outputs.active })
const summary = S.Struct({ ...scan.fields, ids: S.Array(S.Int) })
export const Brief = Program.make('Brief', {
  args: {}, outputs: {}, events: { reported: summary },
  operations: { review: { input: packet, success: packet, error: S.Never } },
})
export const entries = S.Array(scan)
export const Audit = Program.make('Audit', {
  args: {}, outputs: { entries }, events: {},
  operations: { record: { input: scan, success: S.Boolean, error: S.Never } },
})
const programs = { watch: { events: { scanned: scan }, operations: {} }, brief: Brief, audit: Audit }
const missing = Diagnostic.make('remind/missing-notebook', {
  explain: 'The caller must bind an existing notebook to the required name.',
})
const reference = Diagnostic.make('remind/program-reference', {
  explain: 'Remind starts named Programs, not argument references.',
})
const badOutput = Diagnostic.make('remind/unknown-output', {
  explain: 'The named Program must declare the output used in the mapping.',
})
const unsupportedExport = Diagnostic.make('remind/unsupported-export', {
  explain: 'This host can forward only the reported event from Brief.',
})
const unknown = Diagnostic.make('remind/unknown-operation', {
  explain: 'The destination Program must declare the operation used by the handler.',
})
function reject(reason, file, offset, message, hint) {
  throw Object.assign(new Error(message), { diagnostic: Diagnostic.carry(reason, {
    message, location: location(file, offset), hint,
  }) })
}
function requireLiteral(node, file) {
  if (node?._tag === 'start' && node.program._tag !== 'program') {
    const name = node.program.text
    reject(reference, file, node.program.range.start, `Expected a literal ${name} start`, `Use ${name} without $.`)
  }
}

function bind(start, book, books) {
  const file = { path: 'start.fab', text: start }
  const caller = read(start, 'script')
  const [job] = caller.nodes
  requireLiteral(job, file)
  const pair = job?.bindings?.[0]
  const selected = pair?.value.text
  if (caller.faults.length || caller.nodes.length !== 1 || job._tag !== 'start' || job.program.text !== 'remind' ||
      !job.alias || job.args.length || job.bindings?.length !== 1 || pair.field.text !== book ||
      !['mine', 'can'].includes(selected) || !Object.hasOwn(books, selected)) {
    reject(missing, file, pair?.value.range.start ?? job?.range.start ?? 0,
      `Expected an existing notebook for @${book}`, `Supply ${book}: @mine or ${book}: @can in with.`)
  }
  return selected
}

// This host supplies one Watch, one Brief, and optionally one Audit. Resolve
// aliases from the file, never from the position of a start or a handler.
export function plan(source, start, books) {
  const file = {path:'remind.fab', text:source}
  const script = readScript(file)
  if (script.requirements.length !== 1) throw Error('Expected one notebook requirement')
  const [book] = script.requirements
  const selected = bind(start, book, books)
  const catalog = Object.create(null)
  catalog[book] = Notes
  const aliases = new Map()
  let directory
  for (const node of script.starts) {
    requireLiteral(node, file)
    const name = node.program.text
    if (!Object.hasOwn(programs, name) || !script.imports.has(name)) throw Error(`Unavailable Program ${name}`)
    if (aliases.has(name) || node.bindings) throw Error(`Unsupported local start ${name}`)
    if (name === 'watch') {
      const [path] = node.args
      if (node.args.length !== 1 || path.name.text !== 'path' || !['word','quoted'].includes(path.value._tag) ||
          !['./exports','./renders'].includes(path.value.text)) throw Error('Expected a local watch path')
      directory = path.value.text
    } else if (node.args.length) throw Error(`Unexpected arguments to ${name}`)
    aliases.set(name, node.alias.text)
    catalog[node.alias.text] = programs[name]
  }
  const files = aliases.get('watch'), report = aliases.get('brief'), audit = aliases.get('audit')
  if (!files || !report || aliases.size !== script.imports.size) throw Error('Expected starts for each local import')

  const {forward} = script
  if (forward && (forward.binding !== report || forward.event !== 'reported')) {
    reject(unsupportedExport, file, forward.offset, `Cannot forward @${forward.binding}#${forward.event} here`,
      `Use events reported @${report}#reported or omit the export.`)
  }

  // Source ranges come from the parsed use, including in a later handler.
  for (const {first} of script.handlers) {
    const [alias, operation] = first.call.target
    if (alias === audit && !Object.hasOwn(Audit.operations, operation)) {
      reject(unknown, file, first.call.offset, `Missing operation ${alias}.${operation}`, `Use @${audit}:record.`)
    }
    for (const field of first.maps.flatMap(map => map.fields)) {
      const from = field.outputBinding
      if (from && (from !== book || !Object.hasOwn(Notes.outputs, field.field))) {
        reject(badOutput, file, field.offset, `Missing output @${from}.${field.field}`, `Read @${book}.active.`)
      }
    }
  }
  const definitions = checkHandlers(script, catalog)
  const pending = new Set([report, audit].filter(Boolean))
  for (const {when,chain} of definitions) {
    const calls = chain.steps.filter(step => step.kind === 'call')
    if (when[0] !== files || calls.length !== 1 || !pending.delete(calls[0].operation.binding)) {
      throw Error('This host needs one scan handler per destination')
    }
  }
  if (pending.size) throw Error('Missing scan handler for ' + [...pending].join(', '))
  return { directory, book, selected, files, report, audit, definitions, forward }
}
