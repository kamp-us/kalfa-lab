function variant(name, valid, transform) {
  return {
    name, valid,
    wrap: run => async steps => {
      const recording = await run(steps);
      // Even a shared event in two source snapshots gets independent copies.
      return transform(recording.map(s => structuredClone(s)), steps);
    },
  };
}

function reorder(value) {
  if (Array.isArray(value)) return value.map(reorder);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([k, v]) => [k, reorder(v)]));
}

function relabel(history) {
  for (const { reviews, reports } of history) {
    for (const event of [...reviews, ...reports]) event.change = `opaque:${event.change}`;
  }
  return history;
}

// Replay only the new events at each step. Later saves and binding changes
// must not rewrite earlier Brief inputs or listener receipts.
function fault(name) {
  return variant(name, false, (history, steps) => {
    const rows = { mine: [], can: [] };
    const gaps = { mine: 0, can: 0 };
    const reviews = [], reports = [];
    const used = new Set(history.flatMap(s => s.reviews.map(r => r.change)));
    let book, owner, initialRows, stopped = false, seen = 0;

    function review(event) {
      const selected = name === 'opposite-book' ? (book === 'mine' ? 'can' : 'mine') : book;
      const notes = name === 'frozen-at-start' ? initialRows : rows[selected];
      const prefix = event.path + (name === 'missing-colon-check' ? '' : ':');
      const ids = notes.filter(n => n.text.startsWith(prefix)).map(n => n.id);
      reviews.push({ ...event, notes: notes.slice() });
      const receipt = { path: event.path, change: event.change, ids };
      reports.push(receipt);
      if (name === 'double-delivery') reports.push(structuredClone(receipt));
    }

    return history.map((snapshot, i) => {
      const step = steps[i];
      const { reply } = snapshot;
      if (reply?.kind === 'started') {
        book = reply.book;
        owner = step.client;
        initialRows = rows[book].slice();
      } else if (reply?.kind === 'saved') {
        const list = rows[reply.book];
        const duplicate = name === 'deduplicate-text' && list.find(n => n.text === reply.text);
        if (duplicate) reply.id = duplicate.id;
        else {
          reply.id = 7 + list.length + gaps[reply.book];
          list.push({ id: reply.id, text: reply.text });
        }
      } else if (name === 'blank-consumes-id' && reply?.kind === 'refused') {
        const match = /^@(mine|can):save\b/.exec(step.text.trim());
        if (match) gaps[match[1]]++;
      } else if (name === 'rejected-start-rebinds' && book && reply?.kind === 'error') {
        const match = /^remind\s+with\s*\{\s*book:\s*@(mine|can)\s*\}\s+as\s+today$/.exec(step.text.trim());
        if (match) book = match[1];
      }

      if (name === 'prompt-owned-job' && step.op === 'close' && step.client === owner) stopped = true;
      if (name === 'restart-redelivers' && step.op === 'restart' && reports.length) {
        reports.push(structuredClone(reports.at(-1)));
      }
      if (!stopped) {
        for (const event of snapshot.reviews.slice(seen)) review(event);
        if (name === 'recursive-watch' && step.op === 'scan' && /^\.\/exports\/.+\/.+/.test(step.path)) {
          let change = `nested:${i}`;
          while (used.has(change)) change += '!';
          used.add(change);
          review({ path: step.path, change });
        }
      }
      seen = snapshot.reviews.length;
      return { ...snapshot, ...structuredClone({ reviews, reports }) };
    });
  });
}

export const variants = [
  variant('reorder-keys', true, reorder),
  variant('relabel-changes', true, relabel),
  fault('opposite-book'),
  fault('frozen-at-start'),
  fault('rejected-start-rebinds'),
  fault('prompt-owned-job'),
  fault('restart-redelivers'),
  fault('blank-consumes-id'),
  fault('deduplicate-text'),
  fault('recursive-watch'),
  fault('missing-colon-check'),
  fault('double-delivery'),
];
