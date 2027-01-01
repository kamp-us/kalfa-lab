import { read } from '@kalfa/fabsh'
import * as Diagnostic from '@kalfa/diagnostics/Diagnostic'
import { Program } from '@kalfa/program'
import { Schema as S } from 'effect'
import { Notes } from '../../../../examples/notes/whole/Notes.ts'
import { Brief, requireLiteral } from '../remind/plan.mjs'
import { compile } from '../fom.ts'
import { location } from '../name-error.ts'
import { parse } from '../parse.ts'

const scan = S.Struct({ path: S.String, change: S.String })
export const entries = S.Array(scan)
export const Audit = Program.make('Audit', {
  args: {}, outputs: { entries }, events: {},
  operations: { record: { input: scan, success: S.Boolean, error: S.Never } },
})
const unknown = Diagnostic.make('remind/unknown-operation', {
  explain: 'The destination Program must declare the operation used by the handler.',
})

// As in Remind, fabsh reads the header; compile each whole on block in
// isolation, padding it to preserve the offsets into the original file.
export function plan(source, start) {
  const blocks = [...source.matchAll(/^[ \t]*on\s/gm)]
  if (blocks.length !== 2) throw Error('Expected two on blocks')
  const header = source.slice(0, blocks[0].index)
  const route = /^[ \t]*events\s+reported\s+@(\w+)#reported[ \t]*$/m.exec(header)
  if (!route) throw Error('Expected reported export')
  const file = {path:'remind.fab', text:source}
  const parsed = read(header.replace(route[0], ' '.repeat(route[0].length)), 'script')
  const [imports, need, watch, brief, audit] = parsed.nodes
  requireLiteral(watch, file, 'watch')
  requireLiteral(brief, file, 'brief')
  requireLiteral(audit, file, 'audit')
  if (parsed.faults.length || parsed.nodes.length !== 5 || imports._tag !== 'imports' ||
      imports.room.text !== '.' || imports.names.map(n => n.text).join() !== 'watch,brief,audit' ||
      need._tag !== 'requirement' || need.actor.text !== 'book' ||
      [watch, brief, audit].some(n => n._tag !== 'start' || n.bindings || !n.alias) ||
      watch.program.text !== 'watch' || brief.program.text !== 'brief' || audit.program.text !== 'audit' ||
      brief.args.length || audit.args.length || watch.args.length !== 1 || watch.args[0].name.text !== 'path') {
    throw Error('Expected local watch, brief and audit starts and one book requirement')
  }
  const directory = watch.args[0].value.text
  const [files, report, log] = [watch, brief, audit].map(n => n.alias.text)
  if (!['./exports', './renders'].includes(directory) || route[1] !== report ||
      new Set(['book', files, report, log]).size !== 4) throw Error('Invalid wiring')
  const caller = read(start, 'script')
  const [job] = caller.nodes
  requireLiteral(job, {path:'start.fab', text:start}, 'remind')
  if (caller.faults.length || caller.nodes.length !== 1 || job._tag !== 'start' || job.program.text !== 'remind' ||
      job.alias?.text !== 'today' || job.args.length || job.bindings?.length !== 1 ||
      job.bindings[0].field.text !== 'book' || job.bindings[0].value.text !== 'mine') throw Error('Invalid start')

  const catalog = { book: Notes, [files]: { events: { scanned: scan } }, [report]: Brief, [log]: Audit }
  const definitions = blocks.map(({index}, i) => {
    const text = ' '.repeat(index) + source.slice(index, blocks[i + 1]?.index)
    try { return compile(text, catalog, file) } catch (error) {
      if (!error.message.startsWith(`Missing operation ${log}.`)) throw error
      const {offset} = parse(text).first.call
      throw Object.assign(error, {diagnostic: Diagnostic.carry(unknown, {
        message: error.message, location: location(file, offset), hint: `Use @${log}:record.`,
      })})
    }
  })
  const receivers = new Set()
  for (const {when, chain} of definitions) {
    const target = chain.steps.at(-1).operation.binding
    if (when[0] !== files || chain.steps.length !== (target === log ? 1 : 2)) throw Error('Invalid scan handler')
    receivers.add(target)
  }
  if (!receivers.has(report) || !receivers.has(log)) throw Error('Expected both destinations')
  return {directory, files, report, audit:log, definitions}
}
