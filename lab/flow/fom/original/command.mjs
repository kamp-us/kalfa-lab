import { read } from '@kalfa/fabsh'

// Only this example's one-line Save. The packed line grammar still expects an edge after ':'.
export function saveText(line, entry) {
  const { tokens, faults } = read(line, entry)
  const [alias, colon, operation, space, option, gap, value] = tokens
  if (tokens.length !== 7 || alias.raw !== '@mine' || colon.raw !== ':' || operation.raw !== 'save' ||
      space.kind !== 'gap' || option.raw !== '--text' || gap.kind !== 'gap' || value.kind !== 'quoted' ||
      faults.some(f => f.code !== 'expected' || f.expected !== '->')) {
    throw new Error('Expected @mine:save --text "…" on one line')
  }
  return value.text
}
