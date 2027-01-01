function variant(name, change, valid = false) {
  return {
    name,
    ...(valid ? { valid: true } : {}),
    wrap: run => async request => {
      const rows = JSON.parse(JSON.stringify(await run(request)));
      change(rows[0], request[0].mode);
      return rows;
    },
  };
}

function on(mode, change) {
  return (row, current) => {
    if (current === mode) change(row);
  };
}

function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reverseKeys(item)]));
}

function tagOnly({ frames }) {
  for (const frame of frames) {
    for (const answer of frame.answers) {
      if (answer.kind === 'failure') answer.instance = false;
    }
  }
}

export const variants = [
  variant('script publishes a lookalike schema', on('script', row => { row.declared = false; })),
  variant('tag-only refusal on send', on('script', tagOnly)),
  variant('tag-only refusal on lookup', on('lost', tagOnly)),
  variant('same-id resend hidden by deduplication', on('lost', ({ frames }) => {
    for (const frame of frames.slice(1)) frame.inner[2].method = 'send';
  })),
  variant('early reply at cut', on('alias', ({ frames }) => {
    frames[0].answers.push(frames[1].answers[0]);
  })),
  variant('first recovery side effect delayed until second recovery', on('lost', ({ frames }) => {
    frames[1].flags = [];
    frames[1].verified = [];
  })),
  variant('extra execution on inert restart', on('alias', ({ frames }) => {
    frames[3].executed.push(frames[3].executed[0]);
  })),
  variant('outer and inner share request id', on('script', ({ frames }) => {
    for (const frame of frames) frame.inner[0].id = frame.outer[0].id;
  })),
  variant('lookup switches notebooks', on('lost', ({ frames }) => {
    for (const frame of frames.slice(2)) frame.outer[3].notebook += '-new';
  })),
  variant('hardcoded child alias', on('alias', ({ frames }) => {
    for (const frame of frames) for (const call of frame.inner) call.alias = 'tool';
  })),
  variant('flag ignores changed reason', on('swapped', ({ frames }) => {
    for (const frame of frames) for (const flag of frame.flags) flag.reason = 'Missing context';
  })),
  variant('native verifier receives wrong patch', on('native', ({ frames }) => {
    for (const frame of frames) for (const proposal of frame.verified) proposal.patch = 'wrong patch';
  })),
  variant('missing handler blamed on child', on('missing', row => {
    row.error = 'Unhandled NeedsDecision from @tool:propose';
  })),
  variant('wrong handler rejected after launch', on('wrong', ({ frames }) => {
    frames.push({ outer: [], inner: [], executed: [], answers: [], verified: [], flags: [] });
  })),
  variant('typo reports public operation', on('typo', row => {
    row.error = 'Missing operation @repair:missing';
  })),
  variant('reverse object keys', row => {
    const reversed = reverseKeys(row);
    for (const key of Object.keys(row)) delete row[key];
    Object.assign(row, reversed);
  }, true),
  variant('relabel opaque attempt ids', ({ frames }) => {
    for (const frame of frames) {
      for (const call of [...frame.outer, ...frame.inner]) call.id = `opaque:${call.id}`;
    }
  }, true),
];
