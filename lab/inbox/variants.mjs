function forward(box) {
  return {
    accept: request => box.accept(request),
    pending: () => box.pending(),
    finish: id => box.finish(id),
  }
}

export const variants = {
  // A delivery index initialized only from this handle's new arrivals.
  noRecovery: open => (directory, recipient) => {
    const box = open(directory, recipient)
    const arrivals = new Set()
    return {
      ...forward(box),
      accept(request) {
        const result = box.accept(request)
        if (result === 'accepted') arrivals.add(request.id)
        return result
      },
      pending: () => box.pending().filter(request => arrivals.has(request.id)),
    }
  },

  idOrder: open => (directory, recipient) => {
    const box = open(directory, recipient)
    return {
      ...forward(box),
      pending: () => box.pending().sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    }
  },

  // Acknowledging any queued ID advances the queue head.
  uncheckedHead: open => (directory, recipient) => {
    const box = open(directory, recipient)
    return {
      ...forward(box),
      finish(id) {
        const queue = box.pending()
        return queue.some(item => item.id === id) && box.finish(queue[0].id)
      },
    }
  },

  // A pending retry fast path checks the payload but overlooks sender identity.
  ignoreSender: open => (directory, recipient) => {
    const box = open(directory, recipient)
    return {
      ...forward(box),
      accept(request) {
        const prior = box.pending().find(item => item.id === request.id)
        return box.accept(prior ? { ...request, sender: prior.sender } : request)
      },
    }
  },

  // Completed IDs are retained without the original request for comparison.
  tombstoneOnly: open => (directory, recipient) => {
    const box = open(directory, recipient)
    return {
      ...forward(box),
      accept(request) {
        const result = box.accept(request)
        if (result === 'conflict' && !box.pending().some(item => item.id === request.id)) return 'known'
        return result
      },
    }
  },

  copy: open => (directory, recipient) => {
    const box = open(directory, recipient)
    return {
      accept: request => box.accept(structuredClone(request)),
      pending: () => structuredClone(box.pending()),
      finish: id => box.finish(id),
    }
  },
}
