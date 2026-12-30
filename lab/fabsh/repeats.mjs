// Change the returned observation, not the grammar. Keep the original failures as controls.
function changeRoutes(change) {
  return ({ read, hint }) => ({
    read(...args) {
      const result = structuredClone(read(...args))
      change(result.nodes.filter(line => line._tag === 'edge'))
      return result
    },
    hint,
  })
}

export const repeats = {
  staleRevision({ read, hint }) {
    let last
    return {
      read,
      hint(text, entry, cursor, handle) {
        const result = hint(text, entry, cursor, handle)
        if (handle?.revision && last?.text === text && last.entry === entry &&
            last.cursor === cursor && last.handle.path === handle.path &&
            last.handle.revision !== handle.revision) return last.result
        if (handle?.revision) last = { text, entry, cursor, handle, result }
        return result
      },
    }
  },
  stalePath({ read, hint }) {
    let last
    return {
      read,
      hint(text, entry, cursor, handle) {
        const result = hint(text, entry, cursor, handle)
        if (handle && last?.text === text && last.entry === entry && last.cursor === cursor &&
            last.handle?.revision === handle.revision && last.handle?.path !== handle.path) return last.result
        last = { text, entry, cursor, handle, result }
        return result
      },
    }
  },
  staleField: changeRoutes(routes => {
    const [left, right] = routes
    const first = left?.to.map?.[0]
    const second = right?.to.map?.[0]
    if (first && second && left.to.actor?.text === right.to.actor?.text &&
        left.to.input?.text === right.to.input?.text && first.field.text === second.field.text) {
      second.value.text = first.value.text
    }
  }),
  pairedRange: changeRoutes(routes => {
    for (const { to } of routes) {
      for (const { field, value } of to.map ?? []) {
        if (field.text === value.text) value.range = field.range
      }
    }
  }),
  staleTarget: changeRoutes(routes => {
    let previous
    for (const { from, to } of routes) {
      if (to._tag !== 'send') continue
      if (previous && from.actor.text === previous.from.actor.text &&
          from.event.text === previous.from.event.text) to.actor.text = previous.to.actor.text
      previous = { from, to }
    }
  }),
  firstMatchingEvent: ({ read, hint }) => ({
    read,
    hint(text, ...args) {
      const result = structuredClone(hint(text, ...args))
      const { range } = result
      if (result.expected === 'event' && range.start < range.end) {
        const part = text.slice(range.start, range.end)
        range.start = text.indexOf(part)
        range.end = range.start + part.length
      }
      return result
    },
  }),
}
