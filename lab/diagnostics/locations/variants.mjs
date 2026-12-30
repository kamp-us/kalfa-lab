import * as D from './Diagnostic.js'
import * as S from './Diagnostics.js'
import { Effect, Exit, Schema } from 'effect'

// Controls and distinguishing observations for each independent fault.
export const versions = {
  original: true,
  copy: true,                  // Compare values, not shared objects.
  reorder: true,               // Compare roles by name, lists by index.
  carrySwap: false,            // Inspect two distinct scalar locations on the carried value.
  reportSwap: false,           // Inspect both complete scalar roles at the receiver.
  staleRelated: false,         // Repeat a primary with changed roles or a changed list tail.
  repeatHeadLocation: false,   // Check a later location distinct from the head, not just its message.
  filterInvalidTail: false,    // Reject a valid head followed by a malformed item.
  blankFallback: false,        // Reject a whitespace-only related message with a valid primary.
  stripExtra: false,           // Require a defect for one extra role alongside all required roles.
  lateExtra: false,            // Also check the receiver was untouched by that defect.
  skipAfterFailure: false,     // Check delivery of the next good report for the rejected declaration.
  // Follow-up controls, not part of the original nine.
  reuseLocationByMessage: false,
  reuseMessageByLocation: false,
}

const variant = process.env.DIAGNOSTIC_VARIANT
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const validItem = Schema.is(D.RelatedLocation)

function copyItem(item) {
  if (!record(item)) return item
  return record(item.location) ? { ...item, location: { ...item.location } } : { ...item }
}

function swap(roles, locationsOnly) {
  const [a, b] = Object.keys(roles).filter(key => record(roles[key]) && validItem(roles[key]))
  if (b === undefined) return roles
  const left = roles[a], right = roles[b]
  return locationsOnly ? {
    ...roles,
    [a]: { ...left, location: right.location },
    [b]: { ...right, location: left.location },
  } : { ...roles, [a]: right, [b]: left }
}

function transformRole(role, primaryMessage) {
  const list = Array.isArray(role)
  switch (variant) {
    case 'reuseLocationByMessage':
    case 'reuseMessageByLocation': {
      if (!list || !role.every(validItem)) return role
      const cache = new Map()
      return role.map(item => {
        const key = variant === 'reuseLocationByMessage' ? item.message : D.formatLocation(item.location)
        if (!cache.has(key)) cache.set(key, item)
        return cache.get(key)
      })
    }
    case 'copy':
      return list ? role.map(copyItem) : copyItem(role)
    case 'repeatHeadLocation':
      if (!list || !validItem(role[0])) return role
      return role.map((item, i) => i && validItem(item) ? { ...item, location: role[0].location } : item)
    case 'filterInvalidTail':
      return list ? role.filter((item, i) => i === 0 || validItem(item)) : role
    case 'blankFallback': {
      const fallback = item => record(item) && typeof item.message === 'string' && !item.message.trim()
        ? { ...item, message: primaryMessage } : item
      return list ? role.map(fallback) : fallback(role)
    }
  }
  return role
}

function transform(fields, carrying) {
  const roles = fields?.relatedLocations
  if (!record(roles)) return variant === 'copy' ? copyItem(fields) : fields
  if (variant === 'copy' || (!carrying && ['repeatHeadLocation', 'filterInvalidTail', 'blankFallback', 'reuseLocationByMessage', 'reuseMessageByLocation'].includes(variant))) {
    const entries = Object.entries(roles).map(([key, role]) => [key, transformRole(role, fields.message)])
    return { ...(variant === 'copy' ? copyItem(fields) : fields), relatedLocations: Object.fromEntries(entries) }
  }
  if (variant === 'reorder') return { ...fields, relatedLocations: Object.fromEntries(Object.entries(roles).reverse()) }
  if (variant === (carrying ? 'carrySwap' : 'reportSwap')) return { ...fields, relatedLocations: swap(roles, carrying) }
  return fields
}

export function carry(declared, fields) {
  return D.carry(declared, transform(fields, true))
}

// The public validator is the only authority on the set of declared names.
// Retry a rejected payload with one key omitted, without inspecting the declaration.
function extraRole(declared, fields) {
  return Effect.gen(function* () {
    const result = yield* Effect.exit(S.report(declared, fields))
    if (Exit.isSuccess(result)) return
    for (const key of Object.keys(fields.relatedLocations)) {
      const { [key]: omitted, ...rest } = fields.relatedLocations
      const retry = yield* Effect.exit(S.report(declared, { ...fields, relatedLocations: rest }))
      if (Exit.isSuccess(retry)) {
        if (variant === 'stripExtra') return
        break
      }
    }
    return yield* Effect.failCause(result.cause)
  })
}

const previous = new Map()
const rejected = new Set()

function successiveReports(declared, fields) {
  return Effect.gen(function* () {
    // Validate before consulting faulty delivery state so malformed inputs still fail.
    const check = S.report(declared, fields).pipe(Effect.provideService(S.Diagnostics, { report: () => Effect.void }))
    const result = yield* Effect.exit(check)
    if (Exit.isFailure(result)) {
      if (variant === 'skipAfterFailure') rejected.add(declared)
      return yield* Effect.failCause(result.cause)
    }
    if (variant === 'skipAfterFailure') {
      if (rejected.delete(declared) && record(fields.relatedLocations)) return
    } else if (record(fields.relatedLocations)) {
      const last = previous.get(declared)
      const location = D.formatLocation(fields.location)
      if (last && last.location === location && last.message === fields.message) {
        return yield* S.report(declared, { ...fields, relatedLocations: last.roles })
      }
      previous.set(declared, { location, message: fields.message, roles: fields.relatedLocations })
    }
    return yield* S.report(declared, fields)
  })
}

export function report(declared, fields) {
  if ((variant === 'stripExtra' || variant === 'lateExtra') && record(fields?.relatedLocations)) {
    return extraRole(declared, fields)
  }
  if (variant === 'staleRelated' || variant === 'skipAfterFailure') {
    return successiveReports(declared, fields)
  }
  return S.report(declared, transform(fields, false))
}
