export const good = ['original', 'reverse-related-order', 'alternate-wording']
export const bad = [
  'collapse-to-unknown',
  'unknown-as-unavailable',
  'primary-skips-sigil',
  'declaration-at-read',
  'handler-at-pattern',
  'missing-handler',
  'empty-unknown-evidence',
  'anonymous-message',
  'blank-unknown-hint',
]

// Follow-ups after the frozen comparison, not part of its nine faults.
export const adviceFaults = ['suggest-missing-field', 'suggest-body', 'reason-for-every-field', 'negate-advice']

export function change(version, text, result) {
  if (version === 'original' || result.kind !== 'invalid') return result
  const { report } = result
  const unavailable = report.code === 'fabsh/unavailable-value'
  if (!unavailable && report.code !== 'fabsh/unknown-name') return result

  const { location, relatedLocations, ...rest } = report
  const { declaration, errorHandler } = relatedLocations ?? {}
  const update = fields => ({ ...result, report: { ...report, ...fields } })
  const lines = text.split(/\r\n?|\n/)
  const from = loc => lines[loc.line - 1]?.slice(loc.column - 1) ?? ''
  const alias = from(location).match(/^\$[\p{L}\p{M}\p{N}_-]+/u)?.[0]

  switch (version) {
    case 'negate-advice':
      return report.hint.startsWith('Use .reason ')
        ? update({ hint: 'Do not use .reason here; use $comment.body.' }) : result
    case 'suggest-missing-field':
      return update({ hint: 'Use .patch here.' })
    case 'suggest-body':
      return update({ hint: 'Use $comment.body here.' })
    case 'reason-for-every-field':
      return update({ hint: 'Use .reason from the refusal here.' })
    case 'reverse-related-order':
      return unavailable ? update({ relatedLocations: { errorHandler, declaration } }) : result
    case 'alternate-wording':
      if (!alias) return result
      return update({ message: unavailable
        ? `Only the success path defines ${alias}; the refusal cannot read it.`
        : `No binding for ${alias} is in scope here.` })
    case 'collapse-to-unknown':
      if (!unavailable) return result
      return { ...result, report: {
        ...rest, location, code: 'fabsh/unknown-name',
        message: alias ? `No binding for ${alias} is in scope here.` : report.message,
        hint: 'Check the spelling of the name.',
      } }
    case 'unknown-as-unavailable':
      return unavailable ? result : update({ code: 'fabsh/unavailable-value' })
    case 'primary-skips-sigil':
      return update({ location: { ...location, column: location.column + 1 } })
    case 'declaration-at-read':
      if (!unavailable) return result
      return update({ relatedLocations: { ...relatedLocations, declaration: { ...declaration, location } } })
    case 'handler-at-pattern': {
      if (!unavailable) return result
      const start = errorHandler.location
      const prefix = from(start).match(/^on\s*/)?.[0] ?? 'on '
      const pattern = { ...start, column: start.column + prefix.length }
      return update({ relatedLocations: { ...relatedLocations, errorHandler: { ...errorHandler, location: pattern } } })
    }
    case 'missing-handler':
      return unavailable ? update({ relatedLocations: { declaration } }) : result
    case 'empty-unknown-evidence':
      return unavailable ? result : update({ relatedLocations: {} })
    case 'anonymous-message':
      return update({ message: 'This value is not in scope here.' })
    case 'blank-unknown-hint':
      return unavailable ? result : update({ hint: ' ' })
    default:
      throw new RangeError(`Unknown variant: ${version}`)
  }
}
