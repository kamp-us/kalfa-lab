// Each fault edits observations only. Clone each snapshot independently even if
// the recorder shares references, and never feed an edit into a later snapshot.
function variant(name, edit, valid = false) {
  return {
    name, valid,
    wrap: run => async request => {
      const { source, steps, books } = structuredClone(request);
      const recording = await run(request);
      const scans = new Map();
      const reconnected = new Map();
      const waited = new Set();
      const recoveries = [];
      const audit = source.includes(':record');
      const forwarded = /^\s*events\s/m.test(source);
      return recording.map((original, i) => {
        const step = steps[i];
        if (step.op === 'scan') scans.set(step.change, step);
        for (const change of original.pending) waited.add(change);
        if (step.op === 'online') {
          for (const change of recording[i - 1]?.pending ?? []) reconnected.set(change, i);
        }
        if (step.op === 'restart' && steps[i - 1]?.cut) recoveries.push(steps[i - 1]);
        const snapshot = structuredClone(original);
        return edit(snapshot, {
          source, books, scans, audit, forwarded, reconnected, waited, recoveries
        }) ?? snapshot;
      });
    }
  };
}

function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([k, v]) => [k, reverseKeys(v)]));
}

const other = book => book === 'mine' ? 'can' : 'mine';
const event = ({ path, change }) => ({ path, change });

export const variants = [
  variant('detached-reversed-keys', reverseKeys, true),

  // Identical note contents and IDs must not hide the selected read target.
  variant('audit-reconnect-wrong-read-book', (s, { audit, reconnected }) => {
    if (!audit) return;
    for (const read of s.reads) {
      if (reconnected.has(read.change)) read.book = other(read.book);
    }
  }),

  // The read is correct, but Brief gets the other notebook's startup cache.
  variant('wrong-book-applied-to-brief', (s, { books }) => {
    for (const input of s.inputs) {
      const read = s.reads.find(r => r.change === input.change);
      if (read) input.notes = books[other(read.book)].map((text, i) => ({ id: 7 + i, text }));
    }
  }),

  variant('audit-blocked-behind-notes', s => {
    for (const field of ['auditSends', 'auditLookups', 'audit']) {
      s[field] = s[field].filter(e => !s.pending.includes(e.change));
    }
  }),

  // A second attempt is observable even if the receiver deduplicates it.
  variant('answered-restart-resends', (s, { recoveries }) => {
    for (const scan of recoveries) {
      if (scan.cut !== 'audit-answered') continue;
      const index = s.auditSends.findIndex(e => e.change === scan.change);
      if (index >= 0) s.auditSends.splice(index + 1, 0, event(scan));
    }
  }),
  variant('answered-restart-skips-lookup', s => {
    s.auditLookups = [];
  }),
  variant('done-restart-unnecessary-lookup', (s, { recoveries }) => {
    recoveries.forEach((scan, i) => {
      if (scan.cut === 'audit-done') s.auditLookups.splice(i, 0, event(scan));
    });
  }),
  variant('answered-recovery-applies-twice', (s, { recoveries }) => {
    for (const scan of recoveries) {
      if (scan.cut !== 'audit-answered') continue;
      const index = s.audit.findIndex(e => e.change === scan.change);
      if (index >= 0) s.audit.splice(index + 1, 0, event(scan));
    }
  }),
  variant('cut-exits-confused', s => {
    if (s.exit !== null) s.exit = s.exit === 73 ? 74 : 73;
  }),

  variant('dispatch-only-first-route', (s, { audit, source }) => {
    if (!audit) return;
    if (source.indexOf(':record') < source.indexOf(':review')) {
      s.pending = []; s.reads = []; s.inputs = []; s.public = [];
    } else {
      s.auditSends = []; s.auditLookups = []; s.audit = []; s.exit = null;
    }
  }),

  // Treat waiting as successful empty completion, even after reconnect.
  variant('offline-false-empty', (s, { waited, scans, forwarded }) => {
    for (const change of waited) {
      const scan = scans.get(change);
      if (s.pending.includes(change)) {
        // The erroneous empty review bypasses the reader.
        s.inputs.push({ ...event(scan), notes: [] });
        if (forwarded) s.public.push({ ...event(scan), ids: [] });
      }
    }
    s.pending = [];
    s.reads = s.reads.filter(r => !waited.has(r.change));
    for (const input of s.inputs) if (waited.has(input.change)) input.notes = [];
    for (const report of s.public) if (waited.has(report.change)) report.ids = [];
  }),
  variant('real-empty-skips-review', s => {
    const empty = new Set(s.reads.filter(r => !r.notes.length).map(r => r.change));
    s.inputs = s.inputs.filter(e => !empty.has(e.change));
    s.public = s.public.filter(e => !empty.has(e.change));
  }),
  variant('reconnect-reverses-read-order', (s, { reconnected }) => {
    for (const batch of new Set(reconnected.values())) {
      const inBatch = r => reconnected.get(r.change) === batch;
      const replay = s.reads.filter(inBatch);
      s.reads = s.reads.map(r => inBatch(r) ? replay.pop() : r);
    }
  }),
  variant('audit-sends-extra-notes-field', s => {
    for (const send of s.auditSends) send.notes = [];
  }),
  variant('redundant-forwarding', s => {
    s.public = s.public.flatMap(report => [report, structuredClone(report)]);
  })
];
