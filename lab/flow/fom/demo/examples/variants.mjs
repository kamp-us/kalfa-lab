// Each variant observes the same request once and edits only a result copy.
function variant(name, valid, edit) {
  return {
    name, valid,
    wrap: run => async request => {
      const result = { ...await run(request) };
      edit(request, result);
      return result;
    },
  };
}

// Locate an inline JSON object without assuming a particular call separator.
function objects(stdout, transform) {
  return stdout.split('\n').map(line => {
    const start = line.indexOf('{');
    const end = line.lastIndexOf('}');
    if (start < 0 || end < start) return line;
    let value;
    try { value = JSON.parse(line.slice(start, end + 1)); }
    catch { return line; }
    const replacement = transform(value, line.slice(0, start));
    return replacement === undefined ? line
      : line.slice(0, start) + JSON.stringify(replacement) + line.slice(end + 1);
  }).join('\n');
}

function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([k, v]) => [k, reverseKeys(v)]));
}

function unavailable(result) {
  result.status = 1;
  result.stdout = '';
  result.stderr = 'Cannot resolve imports in this room\n';
}

export const variants = [
  variant('original', true, () => {}),
  variant('reversed JSON keys', true, (_, result) => {
    result.stdout = objects(result.stdout, reverseKeys);
  }),
  variant('consistent replacement SHA identities', true, (q, result) => {
    if (q.room !== 'ci') return;
    result.stdout = result.stdout.replace(/\b[0-9a-f]{10}\b/g, sha =>
      sha.replace(/./g, digit => (15 - parseInt(digit, 16)).toString(16)));
  }),

  variant('catalog requires canonical script stem', false, (q, result) => {
    if (q.name && q.name !== q.room) unavailable(result);
  }),
  variant('working directory overrides script room', false, (q, result) => {
    if (q.cwd && q.cwd !== q.room) unavailable(result);
  }),
  variant('moved operation retains old source location', false, (q, result) => {
    if (q.edit === 'moved') result.stderr = result.stderr.replace('.fab:10:5:', '.fab:9:6:');
  }),
  variant('work displayed before missing operation failure', false, (q, result) => {
    if (q.edit === 'missing' || q.edit === 'moved') result.stdout = 'push A 0123456789\n';
  }),
  variant('stale CI completion overwrites current head', false, (q, result) => {
    if (q.room !== 'ci' || q.edit) return;
    result.stdout = result.stdout.replace(
      /^(finish A; report: A ([0-9a-f]{10}) .*?\| current: )B [0-9a-f]{10} pending$/m,
      '$1A $2 passed');
  }),
  variant('unreported failure persisted on reopen', false, (q, result) => {
    if (q.edit !== 'omit-report') return;
    result.stdout = result.stdout.replace(/^(reopen PR from disk .*?) pending$/m, '$1 failed');
  }),
  variant('Overnight ignores edited comment identifier', false, (q, result) => {
    if (q.edit !== 'revision') return;
    result.stdout = objects(result.stdout, (value, prefix) => {
      if (prefix.includes('@pr:flag')) return { ...value, commentId: '42' };
    });
  }),
  variant('Remind default loses second note on change B', false, (q, result) => {
    if (q.room !== 'remind' || q.start) return;
    result.stdout = objects(result.stdout, (value, prefix) => {
      if (prefix.includes('@report:review') && value.change === 'B')
        return { ...value, notes: value.notes.slice(0, 1) };
    });
  }),
  variant('explicit Remind caller leaks default reported IDs', false, (q, result) => {
    if (q.room !== 'remind' || !q.start?.includes('@can')) return;
    result.stdout = objects(result.stdout, (value, prefix) => {
      if (prefix.includes('#reported')) return { ...value, ids: [7, 8] };
    });
  }),
];
