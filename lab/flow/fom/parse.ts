import { read } from '@kalfa/fabsh'
import type { Endpoint } from '../flow.ts'

type Field = { name: string, alias?: string, field: string }
export type Path = {
  maps: { alias?: string, fields: Field[] }[]
  call: { alias?: string, target: Endpoint }
}

const identifier = /^[A-Za-z][A-Za-z0-9_]*$/

export function parse(source: string) {
  // The script reader's line grammar isn't the handler grammar. Consume its
  // raw tokens so a quoted word or operator can't pass as handler syntax.
  const tokens = read(source, 'script').tokens.filter(({ kind }) =>
    kind !== 'gap' && kind !== 'break' && kind !== 'comment')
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
  function fields() {
    want('{')
    const result: Field[] = []
    for (;;) {
      const key = name()
      want(':')
      const raw = take().raw
      const parts = raw.split('.')
      if (parts.length !== 2 || !identifier.test(parts[1]!)) throw new Error(`Invalid field read ${raw}`)
      const alias = parts[0] ? name(parts[0], '$') : undefined
      result.push({ name: key, alias, field: parts[1]! })
      if (peek() !== ',') break
      take()
    }
    want('}')
    return result
  }
  function path(allowMaps: boolean): Path {
    const maps: Path['maps'] = []
    for (;;) {
      const alias = peek()?.startsWith('$') ? name(take().raw, '$') : undefined
      want('->')
      if (allowMaps && peek() === '{') {
        maps.push({ alias, fields: fields() })
        continue
      }
      const binding = take()
      const colon = want(':')
      const op = take()
      if (binding.range.end !== colon.range.start || colon.range.end !== op.range.start) {
        throw new Error('Expected @binding:operation without spaces')
      }
      return { maps, call: { alias, target: [name(binding.raw, '@'), name(op.raw)] } }
    }
  }

  want('on')
  const event = take().raw.split('#')
  if (event.length !== 2) throw new Error('Expected @binding#event')
  const when: Endpoint = [name(event[0]!, '@'), name(event[1]!)]
  want('(')
  const first = path(true)
  const success = path(true)
  want('on')
  const tag = name()
  const grouped = peek() === '('
  if (grouped) take()
  const failure = path(grouped)
  if (grouped) want(')')
  want(')')
  if (peek() !== undefined) throw new Error(`Unexpected ${peek()} after handler`)
  return { when, first, success, tag, failure }
}
