// Black-box adapters only. No subject import and no implementation edits.
// Observation faults change cumulative snapshots, not actual deliveries.
function observe(name, edit, valid = false) {
  return {
    name, valid,
    wrap: run => async request => {
      const snapshots = await run(request);
      return snapshots.map((snapshot, index) => {
        const copy = structuredClone(snapshot);
        edit(copy, request.steps, index);
        return copy;
      });
    },
  };
}

export const variants = [
  {
    // Behavior simulation: configure the real run as if declaration were implicit.
    name: 'implicit-forwarding', valid: false,
    wrap: run => async request => run({ ...request, forward: true }),
  },
  observe('history-includes-private-rows', ({ history, replies }) => {
    for (const { data } of history) {
      const reply = replies.find(row => row.change === data.change);
      if (reply?.notes.length) data.notes = structuredClone(reply.notes);
    }
  }),
  observe('empty-report-dropped-at-bridge', snapshot => {
    for (const key of ['history', 'received']) {
      snapshot[key] = snapshot[key].filter(event => event.data.ids.length > 0);
    }
  }),
  observe('numeric-id-order', ({ emitted, history, received }) => {
    for (const stream of [emitted, history, received]) {
      for (const { data } of stream) data.ids.sort((a, b) => a - b);
    }
  }),
  observe('listener-replays-last-on-reopen', (snapshot, steps, index) => {
    const deliveries = [];
    let cursor = 0;
    for (const step of steps.slice(0, index + 1)) {
      if (step.op === 'export' && cursor < snapshot.received.length) {
        deliveries.push(snapshot.received[cursor++]);
      } else if (step.op === 'restart' && cursor > 0) {
        deliveries.push(structuredClone(snapshot.received[cursor - 1]));
      }
    }
    snapshot.received = deliveries;
  }),
  // Record key insertion order is immaterial; stream and row order are not.
  observe('alternate-event-key-order', ({ emitted, history, received }) => {
    for (const stream of [emitted, history, received]) {
      for (const event of stream) {
        event.data = Object.fromEntries(Object.entries(event.data).reverse());
      }
    }
  }, true),
];
