const streams = ['inputs', 'events', 'reviews', 'reports'];

// Copy each snapshot separately, even when the recording shares its history.
function variant(name, transform, valid = false) {
  return {
    name,
    ...(valid ? { valid: true } : {}),
    wrap: run => async steps => {
      const rows = await run(steps);
      return rows.map((row, i) => transform(structuredClone(row), steps, i));
    },
  };
}

function relabel(row, label) {
  for (const key of streams) {
    row[key] = row[key].map(item => ({ ...item, change: label(item) }));
  }
  return row;
}

function reverseFields(value) {
  if (Array.isArray(value)) return value.map(reverseFields);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([k, v]) => [k, reverseFields(v)]));
}

export const variants = [
  variant('listener works without Watch', row => ({
    ...row, notebook: '', args: {}, inputs: [], events: [],
  })),
  variant('missing birth path', row => ({ ...row, args: {} })),
  variant('birth path derived from alias', row => ({ ...row, args: { path: `./${row.alias}` } })),
  variant('misses filtered before Watch', row => ({ ...row, inputs: row.events })),
  variant('reports without committed events', row => ({ ...row, events: [] })),
  variant('replacement notebook after restart', (row, steps, i) => ({
    ...row,
    notebook: steps.slice(0, i + 1).some(step => step.op === 'restart')
      ? `new:${row.notebook}` : row.notebook,
  })),
  variant('change identity cached by path', row => {
    const first = new Map();
    return relabel(row, ({ path, change }) => {
      if (!first.has(path)) first.set(path, change);
      return first.get(path);
    });
  }),
  variant('Brief receives unrelated change', row => ({
    ...row, reviews: row.reviews.map(r => ({ ...r, change: `other:${r.change}` })),
  })),
  variant('extra delivery field', row => ({
    ...row, reports: row.reports.map(r => ({ ...r, notes: [] })),
  })),
  variant('delivery absent in restart snapshot', (row, steps, i) =>
    steps[i].op === 'restart' ? { ...row, reports: [] } : row),
  variant('reordered fields', reverseFields, true),
  variant('opaque labels', row => {
    row.notebook = `book:${row.notebook}`;
    return relabel(row, item => `candidate:${item.change}`);
  }, true),
];
