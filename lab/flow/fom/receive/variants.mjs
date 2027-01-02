// Each history has at least two submissions, but inspections and restarts
// need not follow either of them.
function secondGate(frames) {
  return frames.filter(frame => frame.atGate)[1];
}

function mapAttempts(frames, transform) {
  for (const frame of frames) frame.attempts = frame.attempts.map(transform);
}

export const variants = [
  {
    name: 'second acknowledgement waits for verification', valid: false,
    change(frames) {
      const frame = secondGate(frames);
      frame.atGate = { ...frame.atGate, reply: null };
      return frames;
    },
  },
  {
    name: 'current verification already counted at gate', valid: false,
    change(frames) {
      const frame = secondGate(frames);
      frame.atGate = { ...frame.atGate, completed: frame.atGate.completed + 1 };
      return frames;
    },
  },
  {
    name: 'decoy handles all traffic', valid: false,
    change(frames, job) {
      const alias = job.target === 'pr' ? 'desk' : 'pr';
      const reroute = entry => ({ ...entry, alias });
      mapAttempts(frames, reroute);
      for (const frame of frames) frame.events = frame.events.map(reroute);
      return frames;
    },
  },
  {
    name: 'second submission sent twice', valid: false,
    change(frames) {
      for (const frame of frames) {
        let sends = 0;
        frame.attempts = frame.attempts.flatMap(a =>
          a.method === 'send' && ++sends === 2 ? [a, { ...a }] : [a]);
      }
      return frames;
    },
  },
  {
    name: 'second occurrence missing from journal', valid: false,
    change(frames) {
      for (const frame of frames) frame.events = frame.events.filter((_, i) => i !== 1);
      return frames;
    },
  },
  {
    name: 'second verification gets truncated problem', valid: false,
    change(frames) {
      for (const frame of frames) {
        frame.verifications = frame.verifications.map((v, i) =>
          i === 1 ? { ...v, problem: v.problem.slice(1) } : v);
      }
      return frames;
    },
  },
  {
    name: 'inspection duplicates or invents an answer', valid: false,
    change(frames, job) {
      const { request, input } = frames.at(-1).attempts.find(a => a.method === 'send');
      const extra = { actor: job.alias, operation: 'receive', request, input,
        reply: { kind: 'success', value: true } };
      for (const frame of frames) {
        if (Array.isArray(frame.reply)) frame.reply = [...frame.reply, extra];
      }
      return frames;
    },
  },
  {
    name: 'unsolicited lookup after submission', valid: false,
    change(frames) {
      for (const frame of frames) {
        const i = frame.attempts.findIndex(a => a.method === 'send');
        if (i < 0) continue;
        const attempts = [...frame.attempts];
        attempts.splice(i + 1, 0, { ...attempts[i], method: 'lookup' });
        frame.attempts = attempts;
      }
      return frames;
    },
  },
  {
    name: 'different opaque request spelling', valid: true,
    change(frames) {
      const rename = entry => ({ ...entry, request: `opaque/${entry.request}` });
      mapAttempts(frames, rename);
      for (const frame of frames) {
        if (Array.isArray(frame.reply)) frame.reply = frame.reply.map(rename);
      }
      return frames;
    },
  },
  {
    name: 'reverse each lookup batch and reorder input keys', valid: true,
    change(frames) {
      let attempts = [];
      for (const frame of frames) {
        const batch = frame.attempts.slice(attempts.length);
        if (Array.isArray(frame.reply)) batch.reverse();
        attempts = attempts.concat(batch.map(entry => {
          const { body, revision, url, id } = entry.input;
          return { ...entry, input: { body, revision, url, id } };
        }));
        frame.attempts = attempts;
      }
      return frames;
    },
  },
];
