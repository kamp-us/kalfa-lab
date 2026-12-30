// Follow-up prediction: after checking one root call, reuse its approval for
// every other call on the same project role, even if the operations differ.
export const firstSibling = inspect => (source, room) => {
  const job = inspect(source, room)
  return {
    uses: job.uses,
    run(project, host) {
      const services = new Map(project)
      for (const [role, service] of project) {
        const open = job.uses.filter(use => use.provider === null && use.role === role)
        if (!open.length) continue
        const first = open.filter(use => use.path[0] === open[0].path[0])
        if (first.every(use => service.offers.includes(use.operation))) {
          services.set(role, { ...service, offers: open.map(use => use.operation) })
        }
      }
      job.run(services, host)
    },
  }
}
