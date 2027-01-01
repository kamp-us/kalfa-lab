// The recordings are JSON values. Round-tripping breaks aliases even within a frame.
function recording(name, change, valid = false) {
  return {
    name,
    ...(valid ? { valid: true } : {}),
    wrap: run => async request => {
      const rows = JSON.parse(JSON.stringify(await run(request)));
      for (const [i, row] of rows.entries()) change(row, request[i]);
      return rows;
    },
  };
}

function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([k, v]) => [k, reverseKeys(v)]));
}

function fault(name, key, mode, change) {
  return recording(name, ({ frames, sha }, job) => {
    if (job.key === key && job.mode === mode) change(frames, sha);
  });
}

export const variants = [
  recording('different property order', row => {
    const reversed = reverseKeys(row);
    for (const k of Object.keys(row)) delete row[k];
    Object.assign(row, reversed);
  }, true),
  recording('fresh request labels', ({ frames }) => {
    for (const { outer, inner } of frames) {
      for (const call of [...outer, ...inner]) call.id = `alternate:${call.id}`;
    }
  }, true),

  fault('caller resends instead of looking up', 'A', 'lost', frames => {
    for (const f of frames.slice(1)) f.outer[1].method = 'send';
  }),
  fault('deduplicated test resend', 'B', 'lost', frames => {
    for (const f of frames.slice(1)) f.inner[2].method = 'send';
  }),
  fault('test lookup uses checkout identity', 'A', 'again', frames => {
    for (const f of frames.slice(2)) f.inner[3].id = f.inner[0].id;
  }),
  fault('lookup uses a new workspace', 'B', 'away', frames => {
    for (const f of frames.slice(2)) f.inner[2].input.directory += '-new';
  }),
  fault('checkout and test share a request id', 'A', 'away', frames => {
    for (const f of frames) f.inner[0].id = f.inner[1].id;
  }),
  fault('replacement notebook contacted while unavailable', 'B', 'away', frames => {
    for (const f of frames.slice(1)) {
      const call = structuredClone(f.inner[1]);
      call.method = 'lookup';
      call.notebook += '-replacement';
      f.inner.splice(2, 0, call);
    }
  }),
  fault('outer notebook changes on recovery', 'A', 'away', frames => {
    for (const f of frames.slice(2)) f.outer[2].notebook += '-other';
  }),
  fault('second restart skips native lookup', 'B', 'again', frames => {
    for (const f of frames.slice(2)) f.inner.pop();
  }),
  fault('native result visible before script receives it', 'A', 'again', frames => {
    frames[1].current = structuredClone(frames[2].current);
  }),
  fault('pending reported as a verdict', 'A', 'away', frames => {
    for (const f of frames.slice(1)) f.reports.unshift(structuredClone(frames[1].current));
  }),
  fault('failure evidence loses observed amount', 'B', 'lost', frames => {
    for (const f of frames.slice(1)) {
      for (const v of [f.current, ...f.answers, ...f.reports]) {
        v.evidence = 'check B failed: expected 375 cents';
      }
    }
  }),
  fault('completed reopen redelivers caller answer', 'B', 'again', frames => {
    const { answers } = frames.at(-1);
    answers.push(structuredClone(answers[0]));
  }),
  fault('lookup executes test handler again', 'A', 'lost', frames => {
    for (const f of frames.slice(1)) {
      f.handlers.push('test');
      f.starts++;
      f.exits.push(0);
    }
  }),
  fault('failed process recorded as successful', 'B', 'again', frames => {
    for (const f of frames) f.exits[0] = 0;
  }),
];
