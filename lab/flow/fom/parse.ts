import { read, type Reading } from '@kalfa/fabsh'
import type { Endpoint } from '../flow.ts'

export type Field = { name: string, field: string, offset: number } & (
  | { argument: true, alias?: never, outputBinding?: never }
  | { argument?: never, alias?: string, outputBinding?: string }
)
type Binding = { alias: string, offset: number }
export type Path = {
  maps: { binding?: Binding, fields: Field[] }[]
  call: { binding?: Binding, target: Endpoint, offset: number }
}

const identifier = /^[A-Za-z][A-Za-z0-9_]*$/
// Match fabsh's start arguments and actor names, including hyphens.
const argumentName = /^[A-Za-z0-9_][A-Za-z0-9_-]*$/

// Keep the original token ranges even in the second or later handler.
export function reader(source: string | Reading['tokens']) {
  const raw = typeof source === 'string' ? read(source, 'script').tokens : source
  let line = 0
  const tokens = raw.flatMap(token => {
    if (token.kind === 'break') line++
    return token.kind === 'gap' || token.kind === 'break' || token.kind === 'comment' ? [] : [{...token,line}]
  })
  let index = 0
  const peek = () => tokens[index]?.raw
  function take() {
    const token = tokens[index++]
    if (!token) throw new Error('Unexpected end of handler')
    return token
  }
  function want(raw: string) {
    const token = take()
    if (token.raw !== raw) throw new Error(`Expected ${raw}, got ${token.raw}`)
    return token
  }
  function name(raw = take().raw, prefix = '') {
    const id = raw.slice(prefix.length)
    if (!raw.startsWith(prefix) || !identifier.test(id)) throw new Error(`Invalid name ${raw}`)
    return id
  }
  function fields(context: 'selector' | 'handler' | 'operation' = 'selector') {
    want('{')
    const result: Field[] = []
    const fieldName = context === 'operation' ? argumentName : identifier
    for (;;) {
      const key = take().raw
      if (!fieldName.test(key)) throw Error(`Invalid name ${key}`)
      want(':')
      const { raw, range } = take()
      const parts = raw.split('.')
      if (context !== 'selector' && parts.length === 1 && raw.startsWith('$')) {
        const field = raw.slice(1)
        if (!argumentName.test(field)) throw Error(`Invalid argument ${raw}`)
        result.push({ name: key, argument: true, field, offset: range.start })
      } else {
        if (parts.length !== 2 || !fieldName.test(parts[1]!)) throw new Error(`Invalid field read ${raw}`)
        const origin = parts[0]?.startsWith('@')
          ? { outputBinding: name(parts[0], '@') }
          : { alias: parts[0] ? name(parts[0], '$') : undefined }
        result.push({ name: key, ...origin, field: parts[1]!, offset: range.start })
      }
      if (peek() !== ',') break
      take()
    }
    want('}')
    return result
  }
  function call(): Path['call'] {
    const target = take()
    const colon = want(':')
    const op = take()
    if (target.range.end !== colon.range.start || colon.range.end !== op.range.start) {
      throw new Error('Expected @binding:operation without spaces')
    }
    // A reference uses the same actor names as a fabsh start, including `node-2`.
    if (!target.raw.startsWith('@') || !argumentName.test(target.raw.slice(1))) throw Error(`Invalid name ${target.raw}`)
    return { target: [target.raw.slice(1), name(op.raw)], offset: target.range.start }
  }
  return { peek, take, want, name, fields, call, previousLine: () => tokens[index-1]?.line }
}

function handler(cursor: ReturnType<typeof reader>) {
  const { peek, take, want, name, fields } = cursor
  function path(allowMaps: boolean): Path {
    const maps: Path['maps'] = []
    for (;;) {
      const token = peek()?.startsWith('$') ? take() : undefined
      const binding = token && { alias: name(token.raw, '$'), offset: token.range.start }
      want('->')
      if (allowMaps && peek() === '{') {
        maps.push({ binding, fields: fields('handler') })
        continue
      }
      return { maps, call: { binding, ...cursor.call() } }
    }
  }

  const {line} = want('on')
  const event = take().raw.split('#')
  if (event.length !== 2) throw new Error('Expected @binding#event')
  const when: Endpoint = [name(event[0]!, '@'), name(event[1]!)]
  const grouped = peek() === '('
  if (grouped) want('(')
  const first = path(true)
  const success: Path[] = []
  while (peek() === '->' || peek()?.startsWith('$')) success.push(path(true))
  if (peek() === 'as') {
    throw new Error('Unexpected as after a call. To name its reply, put $name before the next -> on the success path.')
  }
  let refusal: { errorHandler: number, tag: string, failure: Path } | undefined
  if (grouped && peek() === 'on') {
    const errorHandler = take().range.start
    const tag = name()
    const grouped = peek() === '('
    if (grouped) take()
    const failure = path(grouped)
    if (grouped) want(')')
    refusal = { errorHandler, tag, failure }
  }
  if (grouped) want(')')
  else if (cursor.previousLine() !== line) throw Error('Use parentheses around a multiline handler')
  return { when, first, success, refusal }
}

export function parseOperation(tokens: Reading['tokens']) {
  const { peek, take, want, name, fields, call } = reader(tokens)
  want('operations')
  const operation = name()
  const flags = []
  while (peek() !== '(') {
    const { raw, range } = take()
    const flag = raw.startsWith('--') && argumentName.test(raw.slice(2)) ? raw : undefined
    flags.push({ flag, offset: range.start })
  }
  const offset = want('(').range.start
  // The first call supplies the input schema. Subsequent mappings can mix
  // the original operation arguments with fields from the latest reply.
  want('->')
  const first: Path = { maps: [], call: call() }
  const success: Path[] = []
  while (peek() === '->') {
    take()
    const maps: Path['maps'] = []
    while (peek() === '{') {
      maps.push({ fields: fields('operation') })
      want('->')
    }
    success.push({ maps, call: call() })
  }
  want(')')
  if (peek() !== undefined) throw Error(`Unexpected ${peek()} after operation`)
  return { operation, flags, offset, first, success }
}

export function parse(source: string) {
  const cursor = reader(source)
  const result = handler(cursor)
  if (cursor.peek() !== undefined) throw new Error(`Unexpected ${cursor.peek()} after handler`)
  return result
}

// A nested `on Error` belongs to its handler, not to the script. Let the
// handler grammar consume it before looking for the next subscription.
export function handlers(tokens: Reading['tokens']) {
  const cursor = reader(tokens)
  const result = []
  while (cursor.peek() !== undefined) result.push(handler(cursor))
  if (!result.length) throw new Error('Expected an on handler')
  return result
}
