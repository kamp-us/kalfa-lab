import { read, type Reading } from '@kalfa/fabsh'
import type { Catalog } from '../flow.ts'
import { compileHandler } from './compile.ts'
import type { SourceFile } from './name-error.ts'

// Older experiments accept only ordinary handler snippets. Restrict the
// shared reading here, never reinterpret the source or ignore a fault.
export function handlers({nodes, faults}: Reading) {
  if (faults[0]) throw new Error(faults[0].explanation, {cause:faults[0]})
  if (!nodes.length) throw Error('Expected an on handler')
  return nodes.map(node => {
    if (node._tag !== 'handler') throw Error('Expected an ordinary event handler')
    return node
  })
}

export function parse(source: string) {
  const [first, extra] = handlers(read(source, 'script'))
  if (extra) throw Error('Expected one event handler')
  return first!
}

export function compile(source: string, catalog: Catalog, file?: SourceFile) {
  return compileHandler(parse(source), catalog, file)
}
