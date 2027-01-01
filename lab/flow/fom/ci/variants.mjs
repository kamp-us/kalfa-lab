function variant(name, edit, valid = false) {
  return {
    name,
    valid,
    wrap(run) {
      return async steps => {
        const rows = await run(steps);
        const snapshots = rows.map(row => structuredClone(row));
        edit(snapshots, steps);
        return snapshots;
      };
    },
  };
}

function each(name, mutate) {
  return variant(name, rows => rows.forEach(row => mutate(row)));
}

export const variants = [
  each('second check requested for first push', ({ pushes, runs }) => {
    if (runs[1]) runs[1].commit = pushes[0].sha;
  }),
  each('second check tests stale checkout', ({ pushes, runs }) => {
    if (runs[1]) runs[1].tested = pushes[0].sha;
  }),
  each('failed runner exits successfully', ({ runs }) => {
    for (const run of runs) if (run.exit === 1) run.exit = 0;
  }),
  each('first author retained across pushes', ({ pushes }) => {
    for (const push of pushes) push.author = pushes[0].author;
  }),
  each('receiver attaches second result to first commit', ({ pushes, reports }) => {
    for (const report of reports) {
      if (report.commit === pushes[1]?.sha) report.commit = pushes[0].sha;
    }
  }),
  each('receiver reuses first published test log', ({ reports }) => {
    if (reports[1]) reports[1].evidence = reports[0].evidence;
  }),
  each('pending check displays previous commit', ({ pushes, current }) => {
    if (pushes.length > 1 && current?.verdict === 'pending') {
      current.commit = pushes.at(-2).sha;
    }
  }),
  variant('late completion takes over current result', (rows, steps) => {
    let displayed = null;
    rows.forEach((row, i) => {
      if (steps[i].op === 'push') displayed = null;
      if (steps[i].op === 'finish') displayed = row.reports.at(-1);
      if (displayed) row.current = { ...displayed };
    });
  }),
  variant('saved result loses evidence on reopen', (rows, steps) => {
    let lost;
    rows.forEach((row, i) => {
      if (steps[i].op === 'reopen') lost = row.current?.commit;
      if (row.current && row.current.commit === lost) row.current.evidence = null;
    });
  }),
  variant('reopen starts duplicate check', (rows, steps) => {
    const starts = [];
    rows.forEach((row, i) => {
      if (steps[i].op === 'push' || steps[i].op === 'reopen') {
        const latest = row.runs.at(-1);
        if (latest) starts.push(latest);
      }
      row.runs = starts.map(start => ({ ...start }));
    });
  }),
  variant('opaque nonchronological commit labels', rows => {
    const labels = new Map(rows.at(-1)?.pushes.map(({ sha }, i) =>
      [sha, ['zeta', 'alpha', 'mu'][i]]));
    for (const { pushes, runs, reports, current } of rows) {
      for (const push of pushes) push.sha = labels.get(push.sha);
      for (const run of runs) {
        run.commit = labels.get(run.commit);
        run.tested = labels.get(run.tested);
      }
      for (const report of reports) report.commit = labels.get(report.commit);
      if (current) current.commit = labels.get(current.commit);
    }
  }, true),
  variant('reordered object keys', rows => {
    function reorder(value) {
      if (Array.isArray(value)) return value.map(reorder);
      if (!value || typeof value !== 'object') return value;
      return Object.fromEntries(Object.entries(value).reverse().map(
        ([key, item]) => [key, reorder(item)]));
    }
    rows.forEach((row, i) => { rows[i] = reorder(row); });
  }, true),
];
