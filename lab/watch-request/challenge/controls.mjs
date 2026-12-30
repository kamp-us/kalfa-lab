function mapRoom(room, transform) {
  return new Map(Array.from(room, ([name, entry]) => [name, transform(entry, name)]))
}

function withOpen(host, open) {
  return {
    start: path => host.start(path),
    send: (provider, call) => host.send(provider, call),
    open,
  }
}

function wrapRun(inspect, run) {
  return (source, room) => {
    const job = inspect(source, room)
    return { uses: job.uses, run: (project, host) => run(job, project, host) }
  }
}

function copyCall({ role, operation, request, path }) {
  return { role, operation, request, path: [...path] }
}

export const controls = {
  copy: inspect => (source, room) => {
    const job = inspect(source, room)
    return {
      uses: job.uses.map(({ role, operation, provider, path }) =>
        ({ role, operation, provider, path: [...path] })),
      run(project, host) {
        job.run(mapRoom(project, service => ({
          offers: [...service.offers],
          receive: call => service.receive(copyCall(call)),
        })), {
          start: path => host.start([...path]),
          open(alias) {
            const receive = host.open(alias)
            return call => receive(copyCall(call))
          },
          send: (provider, call) => host.send(provider, copyCall(call)),
        })
      },
    }
  },

  roleWideBinding: inspect => (source, room) => {
    const job = inspect(source, room)
    const bindings = new Map()
    for (const use of job.uses) {
      if (use.provider !== null) bindings.set(use.role, use.provider)
    }
    return {
      uses: job.uses.map(use => use.provider === null && bindings.has(use.role)
        ? { ...use, provider: bindings.get(use.role) } : use),
      run: (project, host) => job.run(project, host),
    }
  },

  anyLocalOperation: inspect => (source, room) => {
    const operations = new Set()
    for (const entry of room.values()) {
      if (typeof entry !== 'string' && 'needs' in entry) {
        for (const need of entry.needs) operations.add(need.operation)
      }
    }
    return inspect(source, mapRoom(room, entry =>
      typeof entry !== 'string' && 'offers' in entry && entry.offers.length
        ? { offers: [...new Set([...entry.offers, ...operations])] } : entry))
  },

  oneWrapperOnly: inspect => (source, room) => {
    const job = inspect(source, room)
    return {
      uses: job.uses.filter(use => use.path.length <= 2),
      run: (project, host) => job.run(project, host),
    }
  },

  implicitLocal: inspect => wrapRun(inspect, (job, project, host) => {
    const locals = new Map()
    const pending = []
    job.run(mapRoom(project, (service, role) => ({
      offers: service.offers,
      receive: call => pending.push({ role, service, call }),
    })), withOpen(host, alias => {
      const receive = host.open(alias)
      locals.set(alias, receive)
      return receive
    }))
    for (const { role, service, call } of pending) {
      if (locals.has(role)) locals.get(role)(call)
      else service.receive(call)
    }
  }),

  firstLocalReceiver: inspect => wrapRun(inspect, (job, project, host) => {
    let first
    job.run(project, withOpen(host, alias => {
      const receive = host.open(alias)
      first ??= receive
      return first
    }))
  }),

  partialProjectMatch: inspect => wrapRun(inspect, (job, project, host) => {
    job.run(mapRoom(project, (service, role) => {
      const required = job.uses.filter(use => use.provider === null && use.role === role)
        .map(use => use.operation)
      if (!required.some(operation => service.offers.includes(operation))) return service
      return {
        offers: [...new Set([...service.offers, ...required])],
        receive: call => service.receive(call),
      }
    }), host)
  }),

  deduplicateProjectCalls: inspect => wrapRun(inspect, (job, project, host) => {
    job.run(mapRoom(project, service => {
      const seen = new Set()
      return {
        offers: service.offers,
        receive(call) {
          if (seen.has(call.operation)) return
          seen.add(call.operation)
          service.receive(call)
        },
      }
    }), host)
  }),

  staleLocalReceiver: inspect => (source, room) => {
    const job = inspect(source, room)
    const cache = new Map()
    return {
      uses: job.uses,
      run(project, host) {
        job.run(project, withOpen(host, alias => {
          const receive = host.open(alias)
          if (!cache.has(alias)) cache.set(alias, receive)
          return cache.get(alias)
        }))
      },
    }
  },
}
