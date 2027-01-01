// Keep the runner's snapshots untouched, including any shared cumulative prefixes.
function variant(name, valid, observe) {
  return {
    name, valid,
    wrap: run => async steps => {
      const rows = await run(steps);
      return observe(rows.map(row => structuredClone(row)), steps);
    },
  };
}

function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).reverse().map(([k, v]) => [k, reverseKeys(v)]));
}

function renameIds(rows) {
  const names = new Map();
  function rename(item, key) {
    if (!(key in item)) return;
    const old = item[key];
    if (!names.has(old)) names.set(old, `opaque:${names.size + 1}`);
    item[key] = names.get(old);
  }
  for (const row of rows) {
    for (const call of row.calls) {
      rename(call, 'request');
      rename(call, 'notebook');
    }
    for (const event of row.saved) rename(event, 'notebook');
    if (Array.isArray(row.reply)) for (const answer of row.reply) rename(answer, 'request');
  }
  return rows;
}

// Apply edits to the new observations for each step, then carry them forward.
function fault(name, edit) {
  return variant(name, false, (rows, steps) => {
    const calls = [], saved = [], submissions = [];
    const locations = { mine: 'mine', can: 'can' };
    const notebooks = new Map();
    let callCount = 0, eventCount = 0;
    for (const [i, row] of rows.entries()) {
      const step = steps[i];
      const batch = {
        step, row, submissions, locations, notebooks,
        calls: row.calls.slice(callCount), events: row.saved.slice(eventCount),
      };
      callCount = row.calls.length;
      eventCount = row.saved.length;
      if (step.op === 'swap') {
        [locations.mine, locations.can] = [locations.can, locations.mine];
      } else if (step.op === 'save') {
        const send = batch.calls[0];
        const location = locations[step.book];
        notebooks.set(location, send.notebook);
        submissions.push({ send, location, lost: !!step.lose, event: batch.events[0] });
      } else if (step.op === 'archive') {
        for (const sub of submissions) {
          if (sub.location === locations[step.book] && sub.event?.id === step.id) sub.archived = true;
        }
      }
      edit(batch);
      calls.push(...batch.calls);
      saved.push(...batch.events);
      row.calls = structuredClone(calls);
      row.saved = structuredClone(saved);
    }
    return rows;
  });
}

function onAnswers(name, edit) {
  return fault(name, batch => {
    if (batch.step.op === 'answers') edit(batch);
  });
}

function filteredHistory(name, keep) {
  return onAnswers(name, batch => {
    const include = (_, i) => keep(batch.submissions[i]);
    batch.row.reply = batch.row.reply.filter(include);
    batch.calls = batch.calls.filter(include);
  });
}

export const variants = [
  variant('reversed object keys', true, reverseKeys),
  variant('consistent opaque ID substitution', true, renameIds),
  filteredHistory('record only after delivery', sub => !sub.lost),
  filteredHistory('inspect only disconnected saves', sub => sub.lost),
  fault('recover automatically on restart', ({ step, submissions, calls }) => {
    if (step.op === 'restart') {
      for (const { send } of submissions) calls.push({ ...send, method: 'lookup' });
    }
  }),
  onAnswers('resend instead of lookup', ({ calls }) => {
    for (const call of calls) call.method = 'send';
  }),
  onAnswers('re-emit saved events on inspection', ({ submissions, events }) => {
    for (const { event } of submissions) if (event) events.push({ ...event });
  }),
  onAnswers('flatten typed refusal', ({ row }) => {
    for (const answer of row.reply) {
      if (answer.reply.kind === 'refused') answer.reply = answer.reply.error;
    }
  }),
  onAnswers('recover latest equal text rather than original request', ({ row, submissions }) => {
    const latest = new Map();
    for (const [i, answer] of row.reply.entries()) {
      latest.set(JSON.stringify([submissions[i].location, answer.text]), answer.reply);
    }
    for (const [i, answer] of row.reply.entries()) {
      answer.reply = structuredClone(latest.get(JSON.stringify([submissions[i].location, answer.text])));
    }
  }),
  onAnswers('derive answers from active notes only', ({ row, submissions }) => {
    row.reply.forEach((answer, i) => {
      if (submissions[i].archived) answer.reply = null;
    });
  }),
  onAnswers('open current name instead of original notebook', ({ calls, locations, notebooks }) => {
    for (const call of calls) {
      const target = locations[call.book];
      if (!notebooks.has(target)) notebooks.set(target, `${call.notebook}:other`);
      call.notebook = notebooks.get(target);
    }
  }),
  onAnswers('rewrite saved reply to current notebook name', ({ row, locations, submissions }) => {
    row.reply.forEach(({ reply }, i) => {
      if (reply.kind === 'saved') reply.book = locations.mine === submissions[i].location ? 'mine' : 'can';
    });
  }),
];
