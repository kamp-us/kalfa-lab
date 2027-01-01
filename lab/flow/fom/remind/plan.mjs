import { read } from '@kalfa/fabsh'
import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import { Program } from '@kalfa/program'
import { Schema as S } from 'effect'
import { Notes } from '../../../../examples/notes/whole/Notes.ts'
import { compile } from '../fom.ts'
import { location } from '../name-error.ts'

const scan = S.Struct({ path: S.String, change: S.String })
const packet = S.Struct({ ...scan.fields, notes: Notes.outputs.active })
const summary = S.Struct({ ...scan.fields, ids: S.Array(S.Int) })
export const Brief = Program.make('Brief', {
  args: {}, outputs: {}, events: { reported: summary },
  operations: { review: { input: packet, success: packet, error: S.Never } },
})
const missing = Diagnostic.make('remind/missing-notebook', {
  explain: 'The caller must bind an existing notebook to the required name.',
})
const reference = Diagnostic.make('remind/program-reference', {
  explain: 'Remind starts named Programs, not argument references.',
})
export function requireLiteral(node, file, name) {
  if (node?._tag === 'start' && node.program._tag !== 'program') {
    reject(reference, file, node.program.range.start, `Expected a literal ${name} start`, `Use ${name} without $.`)
  }
}
const badOutput = Diagnostic.make('remind/unknown-output', {
  explain: 'The named Program must declare the output used in the mapping.',
})
function reject(reason, file, offset, message, hint) {
  throw Object.assign(new Error(message), { diagnostic: Diagnostic.carry(reason, {
    message, location: location(file, offset), hint,
  }) })
}

// Narrow local linker. fabsh owns imports, requirements, starts and with;
// FOM owns the entire handler. Only one optional same-name export as in visibility.
export function plan(source, start, books) {
  const file = { path: 'remind.fab', text: source }
  const handler = /^[ \t]*on\s/m.exec(source)
  if (!handler) throw Error('Expected an on handler')
  const header = source.slice(0, handler.index)
  const route = /^[ \t]*events\s+reported\s+@(\w+)#reported[ \t]*$/m.exec(header)
  const parsed = read(header.replace(route?.[0] ?? '', match => ' '.repeat(match.length)), 'script')
  const [imports, need, watch, brief] = parsed.nodes
  requireLiteral(watch, file, 'watch')
  requireLiteral(brief, file, 'brief')
  if (parsed.faults.length || parsed.nodes.length !== 4 || imports._tag !== 'imports' ||
      imports.room.text !== '.' || imports.names.map(n => n.text).join() !== 'watch,brief' ||
      need._tag !== 'requirement' || watch._tag !== 'start' || brief._tag !== 'start' ||
      watch.program.text !== 'watch' || brief.program.text !== 'brief' || watch.bindings || brief.bindings ||
      brief.args.length || watch.args.length !== 1 || watch.args[0].name.text !== 'path') {
    throw Error('Expected local watch and brief starts and one notebook requirement')
  }
  const directory = watch.args[0].value.text
  const [book, files, report] = [need.actor.text, watch.alias?.text, brief.alias?.text]
  if (!['./exports', './renders'].includes(directory) || !files || !report ||
      new Set([book, files, report]).size !== 3 || (route && route[1] !== report)) throw Error('Invalid local wiring')

  const caller = read(start, 'script')
  const [job] = caller.nodes
  requireLiteral(job, { path: 'start.fab', text: start }, 'remind')
  const pair = job?.bindings?.[0]
  const selected = pair?.value.text
  if (caller.faults.length || caller.nodes.length !== 1 || job._tag !== 'start' || job.program.text !== 'remind' ||
      job.alias?.text !== 'today' || job.args.length || job.bindings?.length !== 1 || pair.field.text !== book ||
      !['mine', 'can'].includes(selected) || !Object.hasOwn(books, selected)) {
    reject(missing, { path: 'start.fab', text: start }, pair?.value.range.start ?? job?.range.start ?? 0,
      `Expected an existing notebook for @${book}`, `Supply ${book}: @mine or ${book}: @can in with.`)
  }
  const text = ' '.repeat(handler.index) + source.slice(handler.index)
  const catalog = { [book]: Notes, [files]: { events: { scanned: scan } }, [report]: Brief }
  let definition
  try { definition = compile(text, catalog, file) } catch (error) {
    const match = /^Missing (?:output @([\w]+\.\w+)|Program (\w+))$/.exec(error.message)
    if (!match) throw error
    const token = read(text, 'script').tokens.find(t => match[1] ? t.raw === '@' + match[1] : t.raw.startsWith('@' + match[2] + '.'))
    if (!token) throw error
    reject(badOutput, file, token.range.start, error.message, `Read @${book}.active.`)
  }
  if (definition.when[0] !== files || definition.chain.steps.length !== 2) throw Error('Expected one scan, map and call')
  return { directory, book, files, report, selected, definition, forward: !!route }
}
