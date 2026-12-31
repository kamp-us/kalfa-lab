import { alternatives, follow } from './send-variants.mjs'

export const valid = ['original', 'copy']
export const sendCases = {
  valid: [...valid, ...Object.keys(alternatives)],
  faulty: Object.keys(follow),
}

const key = (flow, name) => `${flow}:${name}`

const faults = {
  'resolve-at-send'() {
    const bindings = new Map()
    const origins = new Map()
    return {
      bind(flow, name, book) {
        bindings.set(key(flow, name), book)
      },
      hold(flow, request) {
        origins.set(request.id, flow)
        return request
      },
      send(request, books) {
        const book = bindings.get(key(origins.get(request.id), request.name))
        return { ...request, notebook: books[book] }
      },
    }
  },

  'scout-as-ada'() {
    return {
      prepare(flow, input) {
        return { flow, input: input.actor === 'scout' ? { ...input, actor: 'ada' } : input }
      },
    }
  },

  'personal-project-fallback'() {
    const bound = new Set()
    return {
      bind(flow, name) {
        bound.add(key(flow, name))
      },
      prepare(flow, input) {
        const fallback = !bound.has(key(flow, input.name)) && bound.has(key('project', input.name))
        return { flow: fallback ? 'project' : flow, input }
      },
    }
  },

  'one-book-per-flow'() {
    const latest = new Map()
    return {
      bind(flow, name, book) {
        latest.set(flow, book)
      },
      hold(flow, request, books) {
        return { ...request, notebook: books[latest.get(flow)] }
      },
    }
  },

  'pinned-personal-flow'() {
    return {
      prepare(flow, input) {
        return { flow: flow === 'a2' ? 'a1' : flow, input }
      },
    }
  },

  'follow-representative-at-send'() {
    let active = 'a1'
    const bindings = new Map()
    const origins = new Map()
    return {
      represent(flow) {
        active = flow
      },
      bind(flow, name, book) {
        bindings.set(key(flow, name), book)
      },
      hold(flow, request) {
        if (flow === 'a1' || flow === 'a2') origins.set(request.id, flow)
        return request
      },
      send(request, books) {
        const origin = origins.get(request.id)
        if (!origin || origin === active) return request
        const book = bindings.get(key(active, request.name))
        return book ? { ...request, notebook: books[book] } : request
      },
    }
  },

  'global-name-cache'() {
    const latest = new Map()
    return {
      bind(flow, name, book) {
        latest.set(name, book)
      },
      hold(flow, request, books) {
        return { ...request, notebook: books[latest.get(request.name)] }
      },
    }
  },

  'caller-local-project-cache'() {
    const cached = new Map()
    return {
      hold(flow, request) {
        if (flow !== 'project') return request
        const slot = key(request.actor, request.name)
        if (!cached.has(slot)) cached.set(slot, request.notebook)
        return { ...request, notebook: cached.get(slot) }
      },
    }
  },
}

export const faulty = Object.keys(faults)

export function variant(version) {
  if (version === 'original') return {}
  if (version === 'copy') {
    return {
      prepare: (flow, input) => ({ flow, input: { ...input } }),
      hold: (flow, request) => ({ ...request }),
      send: request => ({ ...request }),
    }
  }
  const create = faults[version] ?? follow[version] ?? alternatives[version]
  return create()
}
