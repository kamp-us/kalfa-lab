// Apply each change to every cumulative snapshot, not just the final totals.
function variant(name, valid, transform) {
  return {
    name,
    valid,
    change(frames, job) {
      for (const frame of frames) transform(frame, job);
      return frames;
    },
  };
}

function commentKey({ id, url, revision, body }) {
  return JSON.stringify([id, url, revision, body]);
}

export const variants = [
  variant('independent inner request namespace', true, frame => {
    frame.attempts = frame.attempts.map(a => ({ ...a, request: `inner/${a.request}` }));
  }),

  variant('reverse lookups within each inspection', true, ({ attempts }) => {
    let sends = 0;
    for (let i = 0; i < attempts.length;) {
      if (attempts[i].method === 'send') {
        sends++;
        i++;
      } else {
        // Adjacent inspections each look up all sends so far.
        const batch = attempts.slice(i, i + sends);
        attempts.splice(i, sends, ...batch.reverse());
        i += sends;
      }
    }
  }),

  variant('route the entire operation to the decoy', false, (frame, job) => {
    const other = job.target === 'night' ? 'day' : 'night';
    for (const list of [frame.attempts, frame.events, frame.patches, frame.checks]) {
      for (const entry of list) entry.child = other;
    }
    for (const work of [...frame.patches, ...frame.checks]) work.input.scope = job.scopes[other];
  }),

  variant('retry the first send without repeating work', false, ({ attempts }) => {
    const i = attempts.findIndex(a => a.method === 'send');
    if (i >= 0) attempts.splice(i + 1, 0, { ...attempts[i] });
  }),

  variant('deduplicate repeated comments in the private handler', false, frame => {
    const seen = new Set();
    const keep = frame.events.map(({ input }) => {
      const key = commentKey(input);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    for (const field of ['patches', 'checks']) {
      frame[field] = frame[field].filter((_, i) => keep[i]);
    }
  }),

  variant('lose the first committed event', false, ({ events }) => {
    events.shift();
  }),

  variant('patch using the sibling scope', false, ({ patches }, job) => {
    const scope = job.scopes[job.target === 'night' ? 'day' : 'night'];
    for (const patch of patches) patch.input = { ...patch.input, scope };
  }),

  variant('verify against the wrong repository', false, ({ checks }) => {
    for (const check of checks) check.input = { ...check.input, repository: 'paper' };
  }),

  variant('recover using unrelated inner request IDs', false, ({ attempts }) => {
    for (const attempt of attempts) {
      if (attempt.method === 'lookup') attempt.request = `lost/${attempt.request}`;
    }
  }),

  variant('recover answers under the other public alias', false, ({ reply }, job) => {
    if (!Array.isArray(reply)) return;
    for (const answer of reply) answer.actor = job.alias === 'desk' ? 'queue' : 'desk';
  }),
];
