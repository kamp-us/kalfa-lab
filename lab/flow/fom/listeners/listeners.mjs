import { randomUUID } from 'node:crypto';

export function connect(rows, spec, head) {
  const existing = rows.find(row =>
    row.flow === spec.flow && row.source === spec.source &&
    row.event === spec.event && row.recipient === spec.recipient &&
    row.operation === spec.operation
  );
  if (existing) {
    const kind = existing.map.text === spec.map.text ? 'present' : 'conflict';
    return { rows, kind, listener: existing };
  }

  const listener = { ...spec, id: randomUUID(), since: head };
  return { rows: [...rows, listener], kind: 'connected', listener };
}

export function close(rows, flow) {
  return rows.filter(row => row.flow !== flow);
}

export function eligible(listener, events) {
  return events.filter(event =>
    event.source === listener.source && event.name === listener.event &&
    event.position > listener.since
  );
}
