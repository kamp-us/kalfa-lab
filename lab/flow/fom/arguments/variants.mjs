function variant(name, change, valid = false) {
  return {
    name,
    ...(valid ? { valid: true } : {}),
    wrap: run => async jobs => {
      const rows = structuredClone(await run(jobs));
      rows.forEach((row, i) => change(row, jobs[i]));
      return rows;
    },
  };
}

export const variants = [
  variant('reordered fields and shared receipts', row => {
    row.checkouts = row.checkouts.map(({ commit, repo }) => ({ repo, commit }));
    row.replies = row.replies.map(({ requested, actual, owner }) => ({ owner, actual, requested }));
    row.records = [...row.replies].reverse();
  }, true),

  variant('requested reads checkout reply', (row, { mode }) => {
    if (mode !== 'original') return;
    row.records = row.records.map(r => ({ ...r, requested: r.actual }));
  }),

  variant('owner reads mirror repo', (row, { mode }) => {
    if (mode !== 'original') return;
    row.records = row.records.map(r => ({ ...r, owner: `mirror/${r.owner}` }));
  }),

  variant('last invocation overwrites suspended input', (row, { mode, inputs }) => {
    if (mode !== 'original') return;
    row.records[1] = { ...row.records[1], requested: inputs[1].commit, owner: inputs[1].repo };
  }),

  variant('reversed flags bind by position', (row, { mode }) => {
    if (mode !== 'reverse') return;
    row.records = row.records.map(r => ({ ...r, requested: r.owner, owner: r.requested }));
  }),

  variant('handler ignores swapped references', (row, { mode }) => {
    if (mode !== 'swap') return;
    row.records = row.records.map(r => ({ ...r, requested: r.actual, actual: r.requested }));
  }),

  variant('raw checkout reply escapes', (row, { mode, inputs }) => {
    if (mode !== 'original') return;
    const { commit, repo } = inputs[0];
    row.replies[0] = { commit: `resolved/${commit}`, repo: `mirror/${repo}` };
  }),

  variant('moved typo keeps original location', (row, { mode }) => {
    if (mode !== 'moved') return;
    row.error.line -= 1;
    row.error.column -= 3;
  }),

  variant('duplicate points to first flag', (row, { mode }) => {
    if (mode === 'duplicate') row.error.column -= '--commit '.length;
  }),

  variant('legacy header rejected after launch', (row, { mode }) => {
    if (mode === 'old') row.opened = ['tree', 'log'];
  }),
];
