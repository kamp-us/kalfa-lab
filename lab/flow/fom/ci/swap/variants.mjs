// Rebuild every occurrence independently, including repeated snapshots.
function copy(value, leaf = x => x, reverse = false) {
  if (Array.isArray(value)) return value.map(x => copy(x, leaf, reverse));
  if (value === null || typeof value !== 'object') return leaf(value);
  const entries = Object.entries(value);
  if (reverse) entries.reverse();
  return Object.fromEntries(entries.map(([k, v]) => [k, copy(v, leaf, reverse)]));
}

function fault(name, alter) {
  return {
    name,
    wrap: run => async request => {
      const rows = copy(await run(request));
      alter(rows[0], request[0]);
      return rows;
    },
  };
}

export const variants = [
  fault('script bypasses inner handlers', (row, { mode }) => {
    if (mode === 'script') row.calls = [];
  }),
  fault('renamed runner still dispatches to node', (row, { mode }) => {
    if (mode === 'aliases') {
      for (const call of row.calls) if (call.operation === 'test') call.alias = 'node';
    }
  }),
  fault('second checkout receives first commit', (row, { mode }) => {
    if (mode === 'script') row.calls[2].commit = row.calls[0].commit;
  }),
  fault('unreported duplicate test process', (row, { mode }) => {
    if (mode === 'native') row.exits.push(1);
  }),
  fault('tested HEAD stays on A', (row, { mode }) => {
    if (mode !== 'script') return;
    for (const state of row.states.slice(1)) state.runs[1].tested = state.pushes[0].sha;
  }),
  fault('A temporarily replaces pending B', (row, { mode, order }) => {
    if (mode === 'script' && order === 'AB') {
      const state = row.states[2];
      state.current = copy(state.reports[0]);
    }
  }),
  fault('late A replaces failed B until reopen', (row, { mode, order }) => {
    if (mode === 'native' && order === 'BA') {
      const state = row.states[3];
      state.current = copy(state.reports[1]);
    }
  }),
  fault('reopen drops report history', (row, { mode }) => {
    if (mode === 'script') row.states[4].reports = [];
  }),
  fault('failure evidence quotes wrong amount', (row, { mode }) => {
    if (mode !== 'native') return;
    for (const state of row.states) {
      for (const answer of [...state.reports, state.current]) {
        if (answer.verdict === 'failed') answer.evidence = 'check B failed: expected 375 cents, got 129';
      }
    }
  }),
  fault('script exposes internal exit field', (row, { mode }) => {
    if (mode !== 'script') return;
    for (const state of row.states) {
      for (const answer of state.reports) if (answer.verdict === 'passed') answer.exit = 0;
    }
  }),
  fault('diagnostic ignores changed indentation', (row, { mode }) => {
    if (mode === 'moved') row.error.column = 6;
  }),
  fault('short operation rejected after checkout', (row, { mode }) => {
    if (mode === 'short') row.calls.push({ alias: 'git', operation: 'checkout', commit: 'a'.repeat(40) });
  }),
  {
    name: 'reverse object keys', valid: true,
    wrap: run => async request => {
      const rows = await run(request);
      return copy(rows, x => x, true);
    },
  },
  {
    name: 'exchange SHA labels throughout each job', valid: true,
    wrap: run => async request => {
      const rows = await run(request);
      return rows.map(row => {
        if (!row.states.length) return copy(row);
        const [{ sha: a }, { sha: b }] = row.states[1].pushes;
        return copy(row, x => x === a ? b : x === b ? a : x);
      });
    },
  },
];
