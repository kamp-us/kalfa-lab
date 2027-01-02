function variant(name, transform, valid = false) {
  return {
    name,
    ...(valid ? { valid } : {}),
    wrap: run => async steps => {
      const replies = await run(steps);
      return transform(replies, steps);
    },
  };
}

function saved(name, transform) {
  return variant(name, replies => replies.map((reply, index) =>
    reply?.kind === 'history' && reply.actor === 'mine' && reply.name === 'saved'
      ? { ...reply, events: transform(reply.events, index) }
      : reply));
}

function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).reverse().map(
    ([key, child]) => [key, reverseKeys(child)]));
}

export const variants = [
  saved('collapse identical save texts', events => events.filter((event, i) =>
    events.findIndex(other => other.data.text === event.data.text) === i)),
  saved('newest save first', events => [...events].reverse()),
  saved('reuse occurrence id for equal texts', events => events.map(event => ({
    ...event, id: events.find(other => other.data.text === event.data.text).id,
  }))),
  saved('regenerate occurrence ids on inspection', (events, index) =>
    events.map(event => ({ ...event, id: `${index}:${event.id}` }))),
  saved('confuse notebook-local id 7', events => events.map(event =>
    event.data.id === 7 ? { ...event, data: { ...event.data, text: 'other' } } : event)),
  variant('hide archived saves from history', replies => {
    let archived = false;
    return replies.map(reply => {
      if (reply?.kind === 'success') archived = reply.value.edit === 41;
      return archived && reply?.kind === 'history' && reply.actor === 'mine' && reply.name === 'saved'
        ? { ...reply, events: reply.events.filter(event => event.data.id !== 7) }
        : reply;
    });
  }),
  variant('leave restored note out of active output', replies => {
    let restored = false;
    return replies.map(reply => {
      if (reply?.kind === 'success' && reply.value.id === 7) restored = true;
      return restored && reply?.kind === 'output' && reply.actor === 'mine' && reply.name === 'active'
        ? { ...reply, value: reply.value.filter(note => note.id !== 7) }
        : reply;
    });
  }),
  variant('allow private history inspection', (replies, steps) => replies.map((reply, i) => {
    if (!['@report#reported', '@today#scanned'].includes(steps[i])) return reply;
    const [actor, name] = steps[i].slice(1).split('#');
    return { kind: 'history', actor, name, events: [] };
  })),
  variant('reuse first scan change', replies => {
    let first;
    return replies.map(reply => reply?.kind === 'scan'
      ? { ...reply, reports: reply.reports.map(report => ({ ...report, change: first ??= report.change })) }
      : reply);
  }),
  variant('leak note text in forwarded reports', replies => replies.map(reply => {
    const leak = report => ({ ...report, text: 'same' });
    if (reply?.kind === 'scan') return { ...reply, reports: reply.reports.map(leak) };
    if (reply?.kind !== 'history' || reply.actor !== 'today' || reply.name !== 'reported') return reply;
    return { ...reply, events: reply.events.map(event => ({ ...event, data: leak(event.data) })) };
  })),
  variant('consistent opaque occurrence ids', replies => {
    const ids = new Map();
    return replies.map(reply => reply?.kind !== 'history' ? reply : {
      ...reply, events: reply.events.map(event => {
        if (!ids.has(event.id)) ids.set(event.id, `opaque/${ids.size}`);
        return { ...event, id: ids.get(event.id) };
      }),
    });
  }, true),
  variant('reverse object keys recursively', reverseKeys, true),
];
