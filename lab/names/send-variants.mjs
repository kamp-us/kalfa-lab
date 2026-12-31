export const follow = {
  'session-unbound-retry': () => {
    const missed = new Map(), bindings = new Map()
    return {
      bind(flow, name, book) { bindings.set(`${flow}:${name}`, book) },
      unbound(flow, { id, name, text }) { missed.set(id, { flow, name, text }) },
      reopen() { missed.clear() },
      missing(id, books) {
        const request = missed.get(id)
        if (!request) return
        const book = bindings.get(`${request.flow}:${request.name}`)
        if (book) return { id, text: request.text, notebook: books[book] }
      },
    }
  },
  'personal-project-fallback-at-send': () => {
    const project = new Map(), personal = new Map()
    return {
      bind(flow, name, book) { if (flow === 'project') project.set(name, book) },
      unbound(flow, { id, name, text }) {
        if (flow !== 'project') personal.set(id, { name, text })
      },
      missing(id, books) {
        const request = personal.get(id)
        if (!request) return
        const book = project.get(request.name)
        if (book) return { id, text: request.text, notebook: books[book] }
      },
    }
  },
  'unbound-new-representative': () => {
    let current = 'a1'
    const bindings = new Map(), missed = new Map()
    return {
      bind(flow, name, book) { bindings.set(`${flow}:${name}`, book) },
      represent(flow) { current = flow },
      unbound(flow, request) {
        if (flow === current) missed.set(request.id, { flow, ...request })
      },
      missing(id, books) {
        const request = missed.get(id)
        if (!request || request.flow === current) return
        // The old flow still lacks the name. Fall back to Ada's new flow.
        if (bindings.has(`${request.flow}:${request.name}`)) return
        const book = bindings.get(`${current}:${request.name}`)
        if (book) return { id, text: request.text, notebook: books[book] }
      },
    }
  },
  'restore-binding-after-send': () => {
    const flows = new Map()
    return {
      hold(flow, request) { flows.set(request.id, flow); return request },
      after({ id, name, notebook }) { return { flow: flows.get(id), name, notebook } },
    }
  },
  'cross-name-recipient-cache': () => {
    const flows = new Map(), recipients = new Map()
    return {
      hold(flow, request) { flows.set(request.id, flow); return request },
      bind(flow) { recipients.delete(flow) },
      reopen() { recipients.clear() },
      send(request) {
        const cached = recipients.get(flows.get(request.id))
        return cached && cached.name !== request.name
          ? { ...request, notebook: cached.notebook } : request
      },
      after({ id, name, notebook }) { recipients.set(flows.get(id), { name, notebook }) },
    }
  },
}

export const alternatives = {
  'serialized-hold': () => ({
    hold(flow, request) { return JSON.parse(JSON.stringify(request)) },
  }),
}
