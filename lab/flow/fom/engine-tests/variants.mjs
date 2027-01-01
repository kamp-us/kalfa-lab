// Clone each observation separately, even if the subject shares nested values.
function variant(name, valid, transform) {
  return {
    name, valid,
    wrap: run => async request => {
      const observations = await run(request);
      const snapshots = observations.map(value => structuredClone(value));
      transform(snapshots, request.steps, request.source);
      return snapshots;
    },
  };
}

function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([key, child]) =>
    [key, reverseKeys(child)]));
}

function freshId(snapshots) {
  const used = new Set(snapshots.flatMap(s => s.calls.map(c => c.id)));
  let next = 0;
  return () => {
    let id;
    do { id = `opaque/${++next}`; } while (used.has(id));
    return id;
  };
}

export const variants = [
  variant('reversed object keys', true, snapshots => {
    snapshots.forEach((s, i) => { snapshots[i] = reverseKeys(s); });
  }),

  variant('consistent opaque request IDs', true, snapshots => {
    const allocate = freshId(snapshots);
    const replacements = new Map();
    for (const s of snapshots) for (const call of s.calls) {
      if (!replacements.has(call.id)) replacements.set(call.id, allocate());
      call.id = replacements.get(call.id);
    }
  }),

  variant('opens the example aliases instead of declared starts', false, snapshots => {
    for (const s of snapshots) {
      s.starts = s.starts.map((_, i) => ['pr', 'repair', 'verifier'][i % 3]);
    }
  }),

  variant('flag projection always selects id', false, (snapshots, steps) => {
    const refused = steps.filter(step => step.op === 'comment' && 'reason' in step.decision);
    for (const s of snapshots) {
      const ids = new Map();
      let index = 0;
      for (const call of s.calls) {
        if (call.operation !== 'flag') continue;
        if (call.method === 'send') ids.set(call.id, refused[index++].comment.id);
        call.input.commentId = ids.get(call.id);
      }
      s.flags.forEach((flag, i) => { flag.commentId = refused[i].comment.id; });
    }
  }),

  variant('verify loses the proposed patch', false, snapshots => {
    for (const s of snapshots) {
      for (const call of s.calls) if (call.operation === 'verify') delete call.input.patch;
      for (const input of s.verified) delete input.patch;
    }
  }),

  variant('refusal falls through to verify', false, (snapshots, steps, source) => {
    const allocate = freshId(snapshots);
    const extra = new Map();
    const alias = /@([^:\s]+):verify/.exec(source)[1];
    for (const s of snapshots) {
      let comment;
      let verified = 0;
      s.calls = s.calls.flatMap(call => {
        if (call.operation === 'propose') comment = call.input;
        if (call.operation === 'verify') verified++;
        if (call.operation !== 'flag' || call.method !== 'send') return [call];
        if (!extra.has(call.id)) extra.set(call.id, allocate());
        const input = { comment: structuredClone(comment), patch: call.input.reason };
        s.verified.splice(verified++, 0, structuredClone(input));
        return [call, { method: 'send', alias, operation: 'verify', id: extra.get(call.id), input }];
      });
    }
  }),

  variant('reuses a single request ID per comment', false, snapshots => {
    for (const s of snapshots) {
      const ids = new Map();
      let proposal;
      for (const call of s.calls) {
        if (call.operation === 'propose') proposal = call.id;
        if (call.method === 'send') ids.set(call.id, proposal);
        call.id = ids.get(call.id);
      }
    }
  }),

  variant('assumes committed flag succeeded without lookup', false, snapshots => {
    for (const s of snapshots) s.calls = s.calls.filter(call => call.method !== 'lookup');
  }),

  variant('resends committed flag instead of looking it up', false, snapshots => {
    for (const s of snapshots) for (const call of s.calls) {
      if (call.method === 'lookup') call.method = 'send';
    }
  }),

  variant('lookup uses a new request ID', false, snapshots => {
    const allocate = freshId(snapshots);
    const retries = new Map();
    for (const s of snapshots) for (const call of s.calls) {
      if (call.method !== 'lookup') continue;
      if (!retries.has(call.id)) retries.set(call.id, allocate());
      call.id = retries.get(call.id);
    }
  }),

  variant('marks lost flag done before recovery', false, snapshots => {
    for (const s of snapshots) s.statuses.fill('done');
  }),

  variant('second reopen resurrects completed proposal', false, (snapshots, steps) => {
    const allocate = freshId(snapshots);
    let opens = 0;
    let replay;
    let position;
    snapshots.forEach((s, i) => {
      if (steps[i].op === 'reopen' && ++opens === 2) {
        const first = s.calls.find(call => call.operation === 'propose');
        if (first) {
          replay = { ...first, id: allocate() };
          position = s.calls.length;
        }
      }
      if (replay) s.calls.splice(position, 0, structuredClone(replay));
    });
  }),
];
