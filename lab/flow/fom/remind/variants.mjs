#!/usr/bin/env node
// Each wrapper runs the real job once. Never edit caller-owned commands or results.
function command(name, edit) {
  return {
    name: `command: ${name}`, valid: false,
    wrap: run => async input => {
      const copy = structuredClone(input);
      edit(copy);
      return run(copy);
    },
  };
}

function trace(name, edit) {
  return {
    name: `trace: ${name}`, valid: false,
    wrap: run => async input => {
      const result = await run(input);
      // Break even intra-snapshot references shared by different channels.
      const snapshots = JSON.parse(JSON.stringify(result));
      edit(snapshots);
      return snapshots;
    },
  };
}

export const variants = [
  command('composition drops the declared public event', job => {
    job.source = job.source.replace(/^[ \t]*events[ \t]+reported[ \t]+@[a-z]+#reported[ \t]*(?=\r?$)/m, '');
  }),

  trace('composition leaks private emissions without forwarding', snapshots => {
    for (const s of snapshots) {
      // Only completed replies are candidates: no bypass of the answered cut.
      for (const report of s.reports) {
        if (s.replies.some(r => r.change === report.change) &&
            !s.public.some(r => r.change === report.change)) {
          s.public.push(structuredClone(report));
        }
      }
    }
  }),

  trace('recovery dispatches again instead of looking up', snapshots => {
    for (const s of snapshots) {
      for (const request of s.lookups) {
        const original = s.sends.findIndex(p => p.change === request.change);
        s.sends.splice(original + 1, 0, request);
      }
      s.lookups = [];
    }
  }),

  trace('recovery reuses the pre-save read after mapped exit', snapshots => {
    const interrupted = new Map();
    for (const s of snapshots) {
      if (s.exit === 71) {
        const read = s.reads.at(-1);
        interrupted.set(read.change, read.notes);
      }
      const seen = new Set();
      s.reads = s.reads.filter(r => {
        if (!interrupted.has(r.change)) return true;
        if (seen.has(r.change)) return false;
        seen.add(r.change);
        return true;
      });
      for (const channel of [s.saved, s.sends, s.inputs]) {
        for (const packet of channel) {
          if (interrupted.has(packet.change)) packet.notes = structuredClone(interrupted.get(packet.change));
        }
      }
    }
  }),

  trace('nested-only: Brief input decoder strips the path prefix', snapshots => {
    for (const s of snapshots) {
      for (const packet of s.inputs) {
        const prefix = packet.path + ':';
        for (const row of packet.notes) {
          if (row.text.startsWith(prefix)) row.text = row.text.slice(prefix.length);
        }
      }
    }
  }),

  trace('Brief reports row offsets instead of notebook IDs', snapshots => {
    for (const s of snapshots) {
      for (const report of [...s.reports, ...s.public]) {
        const input = s.inputs.find(p => p.change === report.change);
        report.ids = report.ids.map(id => input.notes.findIndex(row => row.id === id));
      }
    }
  }),

  trace('offline queue coalesces pending notifications', snapshots => {
    for (const s of snapshots) {
      if (s.pending.length > 1) s.pending = s.pending.slice(-1);
    }
  }),

  {
    name: 'valid: detached JSON with reverse object key order', valid: true,
    wrap: run => async input => JSON.parse(JSON.stringify(await run(input)), (_, value) =>
      value && typeof value === 'object' && !Array.isArray(value)
        ? Object.fromEntries(Object.entries(value).reverse()) : value),
  },
];
