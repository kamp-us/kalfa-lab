import { randomUUID } from 'node:crypto';

function connectBy(sameRoute) {
  return (rows, spec, head) => {
    const live = rows.find(row => sameRoute(row, spec));
    if (live) {
      const kind = live.map.text === spec.map.text ? 'present' : 'conflict';
      return { rows, kind, listener: live };
    }
    const listener = { ...spec, id: randomUUID(), since: head };
    return { rows: [...rows, listener], kind: 'connected', listener };
  };
}

const sameEndpoint = (a, b) => a.flow === b.flow && a.source === b.source &&
  a.event === b.event && a.recipient === b.recipient;
const sameRoute = (a, b) => sameEndpoint(a, b) && a.operation === b.operation;

export const variants = {
  authorScoped: real => ({
    ...real,
    connect: connectBy((a, b) => sameRoute(a, b) && a.author === b.author),
  }),
  ignoresOperation: real => ({ ...real, connect: connectBy(sameEndpoint) }),
  refreshesStart: real => ({
    ...real,
    connect(rows, spec, head) {
      const result = real.connect(rows, spec, head);
      if (result.kind !== 'present') return result;
      const listener = { ...result.listener, since: head };
      return { ...result, listener, rows: result.rows.map(row =>
        row.id === listener.id ? listener : row) };
    },
  }),
  inclusiveStart: real => ({
    ...real,
    eligible: (listener, events) => events.filter(event =>
      event.source === listener.source && event.name === listener.event &&
      event.position >= listener.since),
  }),
  closesSharedRecipients: real => ({
    ...real,
    close(rows, flow) {
      const recipients = new Set(rows.filter(row => row.flow === flow).map(row => row.recipient));
      return rows.filter(row => !recipients.has(row.recipient));
    },
  }),
  detached: real => ({
    connect: (...args) => structuredClone(real.connect(...args)),
    close: (...args) => structuredClone(real.close(...args)),
    eligible: (...args) => structuredClone(real.eligible(...args)),
  }),
  validAlternative: real => ({
    ...real,
    connect: connectBy(sameRoute),
    close: (rows, flow) => rows.filter(row => row.flow !== flow),
    eligible: (listener, events) => events.filter(event =>
      event.position > listener.since && event.name === listener.event &&
      event.source === listener.source),
  }),
};
