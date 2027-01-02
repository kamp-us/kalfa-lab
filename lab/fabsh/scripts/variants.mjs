// Copy each occurrence separately, including nodes shared with normalized.
function copy(value, visit, reverse = false) {
  if (value === null || typeof value !== 'object') return value
  if (Array.isArray(value)) {
    const items = value.map(item => copy(item, visit, reverse))
    visit(items)
    return items
  }
  const entries = Object.entries(value)
  if (reverse) entries.reverse()
  const record = Object.fromEntries(entries.map(([key, item]) =>
    [key, copy(item, visit, reverse)]))
  visit(record)
  return record
}

function variant(name, { reading, completion, reverse = false, valid = false }) {
  return {
    name, valid,
    wrap({ read, hint }) {
      return {
        read(...args) {
          const result = read(...args)
          if (!reading && !valid) return result
          return copy(result, reading ? reading(args[0], result) : () => {}, reverse)
        },
        hint(...args) {
          const result = hint(...args)
          if (!completion && !valid) return result
          return copy(result, completion ? completion(args[0]) : () => {}, reverse)
        }
      }
    }
  }
}

export const variants = [
  variant('refusal-scope', {
    reading: () => node => {
      if (node._tag !== 'handler' || !node.refusal) return
      for (const map of node.refusal.failure.maps) {
        for (const field of map.fields) delete field.alias
      }
    }
  }),
  variant('operation-tail', {
    reading: () => node => {
      if (node._tag === 'operation' && node.success?.length) node.success = []
    }
  }),
  variant('emit-finality', {
    reading: () => route => {
      if (route.emit?.final === true) route.emit.final = false
    }
  }),
  variant('question-recipient', {
    reading: () => node => {
      if (node._tag === 'question') node.call.target[0] = node.when[0]
    }
  }),
  variant('recovery-boundary', {
    reading(source, result) {
      const bad = result.faults.length ? /->\s*\?\s*->\s*\{/.exec(source) : null
      const next = bad && result.nodes.find(node =>
        node._tag === 'handler' && node.range.start > bad.index)
      return items => {
        if (!next || !Array.isArray(items)) return
        const index = items.findIndex(item => item?._tag === 'handler' &&
          item.range.start === next.range.start)
        if (index !== -1) items.splice(index, 1)
      }
    }
  }),
  variant('call-position', {
    reading: source => call => {
      if (Array.isArray(call.target) && source[call.offset] === '@') {
        call.offset = Array.from(source.slice(0, call.offset)).length
      }
    }
  }),
  variant('completion-span', {
    completion: source => value => {
      if (value.expected === 'operation' && source[value.range?.start - 1] === ':') {
        value.range.start--
      }
    }
  }),
  variant('detached-records', { valid: true }),
  variant('alternate-key-order', { valid: true, reverse: true })
]
