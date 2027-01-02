const variant = (name, valid, decorate) => ({
  name,
  valid,
  wrap: ({ dispatcher, PendingDelivery, Effect }) => ({
    dispatcher: decorate(dispatcher, PendingDelivery, Effect),
    PendingDelivery,
    Effect,
  }),
})

const mapHosts = (hosts, transform) =>
  new Map(Array.from(hosts, ([alias, host]) => [alias, transform(host)]))

export const variants = [
  variant('pass-local journal cache', false, (create, _, Effect) =>
    (plan, inputs, client, options) => {
      const snapshots = new Map()
      const hosts = mapHosts(inputs.hosts, host => ({
        ...host,
        log: Effect.map(host.log, journal => {
          if (!snapshots.has(host)) {
            snapshots.set(host, { ...journal, events: journal.events.slice() })
          }
          return snapshots.get(host)
        }),
      }))
      const dispatch = create(plan, { ...inputs, hosts }, client, options)
      return () => {
        snapshots.clear()
        return dispatch()
      }
    }),

  variant('checkpoint accepted deliveries', false, create =>
    (plan, inputs, client, options) => {
      const handle = async (event, io) => {
        const status = await inputs.handle(event, io)
        if (status === 'pending') {
          options.progress.save(JSON.stringify(['delivered', event.id]), true)
        }
        return status
      }
      return create(plan, { ...inputs, handle }, client, options)
    }),

  variant('defer outstanding work to next pass', false, (create, PendingDelivery) =>
    (...args) => {
      const dispatch = create(...args)
      return async () => {
        try {
          return await dispatch()
        } catch (error) {
          if (!(error instanceof PendingDelivery)) throw error
        }
      }
    }),

  variant('retry transient child wait once', false, (create, PendingDelivery) =>
    (plan, inputs, client, options) => {
      const retried = new Set()
      const hosts = mapHosts(inputs.hosts, host => !host.dispatch ? host : {
        ...host,
        async dispatch() {
          try {
            return await host.dispatch()
          } catch (error) {
            if (!(error instanceof PendingDelivery) || retried.has(host)) throw error
            retried.add(host)
            return host.dispatch()
          }
        },
      })
      const dispatch = create(plan, { ...inputs, hosts }, client, options)
      return () => {
        retried.clear()
        return dispatch()
      }
    }),

  variant('copy event envelope at handler boundary', true, create =>
    (plan, inputs, client, options) => create(plan, {
      ...inputs,
      handle: (event, io) => inputs.handle({ ...event }, io),
    }, client, options)),
]
