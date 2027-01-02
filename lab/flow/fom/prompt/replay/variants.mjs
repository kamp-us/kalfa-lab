// Rebuild each occurrence independently: cumulative frames may share objects.
function rebuild(value, reverse = false) {
  if (Array.isArray(value)) return value.map(item => rebuild(item, reverse));
  if (value === null || typeof value !== 'object') return value;
  const entries = Object.entries(value);
  if (reverse) entries.reverse();
  return Object.fromEntries(entries.map(([key, item]) => [key, rebuild(item, reverse)]));
}

function relabel(rows) {
  const labels = new Map(['change', 'request', 'notebook'].map(key => [key, new Map()]));
  function visit(value) {
    if (value === null || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      const domain = labels.get(key);
      if (!domain) visit(item);
      else {
        if (!domain.has(item)) domain.set(item, `${key}:${domain.size + 1}`);
        value[key] = domain.get(item);
      }
    }
  }
  visit(rows);
}

function fault(name, cut, alter) {
  return {
    name,
    wrap: run => async input => {
      const rows = rebuild(await run(input));
      rows.forEach(({ frames }, index) => {
        if (input[index].cut === cut) alter(frames);
      });
      return rows;
    },
  };
}

function fresh(frames, key) {
  const used = new Set(frames.flatMap(frame => frame.sends.map(send => send[key])));
  let id = `extra-${key}`;
  while (used.has(id)) id += '-';
  return id;
}

function replay(frames, from, operation) {
  const request = fresh(frames, 'request');
  for (const { sends } of frames.slice(from)) {
    const index = sends.findIndex(send => send.operation === operation);
    sends.splice(index + 1, 0, { ...sends[index], request });
  }
}

export const variants = [
  {
    name: 'reverse object keys', valid: true,
    wrap: run => async input => rebuild(await run(input), true),
  },
  {
    name: 'rename opaque identifiers', valid: true,
    wrap: run => async input => {
      const rows = rebuild(await run(input));
      relabel(rows);
      return rows;
    },
  },
  fault('watch waits until second reopen', 'watch', frames => {
    frames[1] = rebuild(frames[0]);
  }),
  fault('brief resends recorded review', 'brief', frames => replay(frames, 1, 'review')),
  fault('listener resends on second reopen', 'listener', frames => replay(frames, 2, 'receive')),
  fault('unexpected field on first inbox snapshot', 'clean', frames => {
    frames[0].inbox[0].extra = true;
  }),
  fault('B review omits earlier note', 'watch', frames => {
    const { reviews, sends } = frames[3];
    reviews[1].notes.shift();
    sends.findLast(send => send.operation === 'review').input.notes.shift();
  }),
  fault('B reuses A change throughout', 'brief', frames => {
    const { scans, reviews, reports, inbox, sends } = frames[3];
    const change = scans[0].change;
    for (const records of [scans, reviews, reports, inbox]) records[1].change = change;
    for (const send of sends.slice(2)) send.input.change = change;
  }),
  fault('B receive reuses A receive request', 'listener', frames => {
    const receives = frames[3].sends.filter(send => send.operation === 'receive');
    receives[1].request = receives[0].request;
  }),
  fault('review notebook changes for B', 'clean', frames => {
    frames[3].sends.findLast(send => send.operation === 'review').notebook = fresh(frames, 'notebook');
  }),
];
