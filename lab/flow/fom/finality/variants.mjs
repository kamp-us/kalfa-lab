// Each recording is private to one variant. Keep cumulative edits consistent
// across snapshots unless the fault is specific to a single observation.
function comment({ id, revision }) {
  return { id, revision, body: 'Fix ' + id, url: 'local/' + id };
}

export const variants = [
  {
    name: 'restart forgets the child ended',
    valid: false,
    change(frames, job) {
      if (job.final) {
        const restart = job.steps.indexOf('restart');
        frames.forEach((frame, i) => {
          if (i > restart && frame.reply?.kind === 'error') {
            frame.reply = { kind: 'success', value: true };
          }
        });
      }
      return frames;
    },
  },
  {
    name: 'ended rejection comes after a native send',
    valid: false,
    change(frames, job) {
      if (!job.final) return frames;
      const i = frames.findIndex(frame => frame.reply?.kind === 'error');
      if (i < 0) return frames;
      const offset = frames[i].attempts.length;
      const input = comment(job.steps[i]);
      const ids = new Set(frames.at(-1).attempts.map(a => a.request));
      let request = 'late-send';
      while (ids.has(request)) request += '-';
      for (const frame of frames.slice(i)) {
        frame.attempts = [...frame.attempts];
        frame.attempts.splice(offset, 0, { method: 'send', request, input });
      }
      return frames;
    },
  },
  {
    name: 'ending suppresses the parent flag',
    valid: false,
    change(frames, job) {
      if (job.final) for (const frame of frames) frame.records = [];
      return frames;
    },
  },
  {
    name: 'saved answer disappears after restart',
    valid: false,
    change(frames, job) {
      if (job.final) {
        for (const frame of frames.slice(job.steps.indexOf('restart') + 1)) {
          if (Array.isArray(frame.reply)) frame.reply = frame.reply.slice(1);
        }
      }
      return frames;
    },
  },
  {
    name: 'ordinary repeat skips native delivery',
    valid: false,
    change(frames, job) {
      if (job.final) return frames;
      for (const frame of frames) {
        const seen = new Set();
        frame.attempts = frame.attempts.filter(({ method, input }) => {
          if (method !== 'send') return true;
          const key = `${input.id}:${input.revision}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      }
      return frames;
    },
  },
  {
    name: 'forwarded event drops check evidence',
    valid: false,
    change(frames) {
      for (const frame of frames) {
        frame.events = frame.events.map(({ id, data }) => ({ id, data: { commentId: data.commentId } }));
      }
      return frames;
    },
  },
  {
    name: 'historical lookup reconstructs the wrong body',
    valid: false,
    change(frames) {
      for (const frame of frames) {
        frame.attempts = frame.attempts.map(a => a.method === 'lookup'
          ? { ...a, input: { ...a.input, body: 'Fix' } } : a);
      }
      return frames;
    },
  },
  {
    name: 'restart transiently replays a parent action',
    valid: false,
    change(frames, job) {
      frames.forEach((frame, i) => {
        if (job.steps[i] === 'restart' && frame.records.length) {
          frame.records = [...frame.records, frame.records[0]];
        }
      });
      return frames;
    },
  },
  {
    name: 'independent opaque caller, native and event identifiers',
    valid: true,
    change(frames) {
      for (const frame of frames) {
        if (Array.isArray(frame.reply)) {
          frame.reply = frame.reply.map(a => ({ ...a, request: 'caller/' + a.request }));
        }
        frame.attempts = frame.attempts.map(a => ({ ...a, request: 'native/' + a.request }));
        frame.events = frame.events.map(e => ({ ...e, id: 'event/' + e.id }));
      }
      return frames;
    },
  },
  {
    name: 'alternate ended diagnostic with optional column',
    valid: true,
    change(frames) {
      for (const frame of frames) {
        if (frame.reply?.kind === 'error') {
          frame.reply = { kind: 'error', message: 'ENDED: child cannot accept input', column: 7 };
        }
      }
      return frames;
    },
  },
];
