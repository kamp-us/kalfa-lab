// Commands change the legal history passed to the subject. Observations change
// only detached evidence; they do not claim a second real submit or commit.
const copy = value => structuredClone(value);

function commands(name, edit) {
  return {
    name: `commands: ${name}`, valid: false,
    wrap: run => async request => {
      const input = copy(request);
      edit(input);
      return run(input);
    },
  };
}

function observations(name, edit, valid = false) {
  return {
    name: `observations: ${name}`, valid,
    wrap: run => async request => {
      const { steps } = copy(request);
      const snapshots = await run(request);
      return snapshots.map((snapshot, i) => {
        const out = copy(snapshot);
        edit(out, steps[i], i, steps, snapshots);
        return out;
      });
    },
  };
}

export const variants = [
  commands('watch accepts a sibling directory', ({ source, steps }) => {
    const root = source.includes('"./renders"') ? './renders' : './exports';
    for (const step of steps) {
      if (step.op !== 'scan' || step.cut) continue;
      const slash = step.path.lastIndexOf('/');
      if (step.path.slice(0, slash) !== root) {
        step.path = root + step.path.slice(slash);
      }
    }
  }),

  commands('deduplicate by path instead of change', ({ steps }) => {
    const seen = new Set();
    steps.forEach((step, i) => {
      if (step.op !== 'scan') return;
      // A cut must still happen so that its recovery remains legal.
      if (!step.cut && seen.has(step.path)) steps[i] = { op: 'inspect' };
      seen.add(step.path);
    });
  }),

  observations('Audit commit hidden until Brief finishes', out => {
    out.audit = out.audit.filter(scan => !out.pending.includes(scan.change));
  }),

  observations('offline queue lost on reopen', (out, step, i, steps, snapshots) => {
    const lost = new Set();
    for (let j = 1; j <= i; j++) {
      if (steps[j].op === 'restart') {
        snapshots[j - 1].pending.forEach(change => lost.add(change));
      }
    }
    out.pending = out.pending.filter(change => !lost.has(change));
    for (const key of ['reads', 'reviewSends', 'inputs', 'replies', 'public']) {
      out[key] = out[key].filter(item => !lost.has(item.change));
    }
  }),

  observations('resubmit confirmed Audit while review is pending', (out, _, i, steps, snapshots) => {
    for (let j = i; j >= 1; j--) {
      if (steps[j].op !== 'restart' || steps[j - 1].cut !== 'done') continue;
      const previous = snapshots[j - 1];
      const scan = previous.audit.find(item => item.change === steps[j - 1].change);
      if (scan) out.auditSends.splice(previous.auditSends.length, 0, copy(scan));
    }
  }),

  observations('skip recovery lookup after unanswered confirmation', out => {
    out.auditLookups = [];
  }),

  observations('reuse first active read for later Brief submissions', out => {
    const first = out.reads[0];
    if (!first) return;
    for (const packet of out.reviewSends) packet.notes = copy(first.notes);
  }),

  observations('Brief drops empty reports', out => {
    out.public = out.public.filter(report => report.ids.length > 0);
  }),

  observations('reverse JSON object member order', out => {
    // Arrays (including waiting work and rows) retain their exact order.
    function reorder(value) {
      if (!value || typeof value !== 'object') return;
      Object.values(value).forEach(reorder);
      if (Array.isArray(value)) return;
      const entries = Object.entries(value).reverse();
      for (const [key] of entries) delete value[key];
      for (const [key, item] of entries) value[key] = item;
    }
    reorder(out);
  }, true),
];
