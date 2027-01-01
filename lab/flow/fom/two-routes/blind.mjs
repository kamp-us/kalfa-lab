#!/usr/bin/env node
import assert from 'node:assert/strict';

const start = 'remind with { book: @mine } as today';
function author(root, reversed, [files, report, log]) {
  const review = `on @${files}#scanned (
  -> { path: .path, change: .change, notes: @book.active }
  -> @${report}:review
)`;
  const record = `on @${files}#scanned (
  -> @${log}:record
)`;
  return `from . use watch, brief, audit
use @book

watch --path "${root}" as ${files}
brief as ${report}
audit as ${log}

events reported @${report}#reported

${reversed ? record : review}

${reversed ? review : record}
`;
}

const standard = ['files', 'report', 'log'];
const renamed = ['clips', 'digest', 'ledger'];
const out = './exports', alt = './renders';
const mix = `${out}/mix.wav`, stem = `${out}/stem.wav`, render = `${alt}/mix.wav`;
const scan = (path, change, cut) => ({ op: 'scan', path, change, ...(cut && { cut }) });
const add = text => ({ op: 'add', text });
const archive = id => ({ op: 'archive', id });
const offline = { op: 'offline' }, online = { op: 'online' };
const restart = { op: 'restart' }, inspect = { op: 'inspect' };

const histories = [
  ['literal matching and fresh online work', out, false, standard,
    [`${mix}:first`, `${mix}x:near`, `${mix} :space`, `x${mix}:embedded`, `${out}/mixXwav:dot`, `${mix}:second:tail`],
    [scan(render, 'skip1'), scan(mix, 'M9'), archive(7), add(`${mix}:third`), restart, scan(mix, 'M1'), inspect]],
  ['confirmed cut behind older work', out, true, standard,
    [`${stem}:obsolete`, `${mix}:keep`],
    [offline, scan(stem, 'Z3'), scan(mix, 'A2', 'done'), restart, archive(7), add(`${stem}:current`),
      scan(stem, 'B1'), inspect, online, restart]],
  ['unconfirmed cut and repeat recovery', alt, true, renamed,
    [`${render}:old`, `${mix}:elsewhere`],
    [scan(mix, 'skip2'), offline, scan(render, 'X8', 'answered'), restart, restart, archive(7),
      scan(render, 'X7'), add(`${render}:new`), online, restart]],
  ['empty ready book and nonmatching notes', alt, false, renamed, [],
    [scan(render, 'E1'), add(`${render}:only`), scan(`${alt}/other.wav`, 'E2'), offline,
      scan(render, 'E3'), archive(7), restart, online]],
  ['two cut boundaries on one path', out, false, standard, [`${mix}:live`],
    [offline, scan(mix, 'C2', 'answered'), restart, scan(mix, 'C1', 'done'), restart, online, inspect]],
];

// Compute expectations before handing a separate copy of the job to run.
function predict(root, notes, steps) {
  let next = 7;
  let active = notes.map(text => ({ id: next++, text }));
  let available = true, missingConfirmation;
  const queue = [];
  const state = { pending: [], auditSends: [], auditLookups: [], audit: [], reads: [],
    reviewSends: [], inputs: [], replies: [], public: [], exit: null };
  return steps.map(step => {
    state.exit = null;
    switch (step.op) {
      case 'offline': available = false; break;
      case 'online': available = true; break;
      case 'add': active.push({ id: next++, text: step.text }); break;
      case 'archive': active = active.filter(row => row.id !== step.id); break;
      case 'restart':
        if (missingConfirmation) state.auditLookups.push(missingConfirmation);
        missingConfirmation = undefined;
        break;
      case 'scan': {
        const { path, change, cut } = step;
        if (path.slice(0, path.lastIndexOf('/')) !== root) break;
        const event = { path, change };
        state.auditSends.push(event);
        state.audit.push(event);
        queue.push(event);
        if (cut) state.exit = cut === 'answered' ? 74 : 73;
        if (cut === 'answered') missingConfirmation = event;
        break;
      }
    }
    if (available) for (const event of queue.splice(0)) {
      const rows = active.slice();
      const matches = rows.filter(row => row.text.startsWith(event.path + ':'));
      state.reads.push({ change: event.change, notes: rows });
      state.reviewSends.push({ ...event, notes: rows });
      state.inputs.push({ ...event, notes: rows });
      state.replies.push({ ...event, notes: matches });
      state.public.push({ ...event, ids: matches.map(row => row.id) });
    }
    state.pending = queue.map(event => event.change);
    return structuredClone(state);
  });
}

export async function check(run) {
  for (const [name, root, reversed, aliases, notes, steps] of histories) {
    const expected = predict(root, notes, steps);
    const job = { source: author(root, reversed, aliases), start, notes, steps };
    let actual;
    try {
      actual = await run(structuredClone(job));
    } catch (error) {
      assert.fail(`${name}: run threw ${error}`);
    }
    assert.ok(Array.isArray(actual), `${name}: expected snapshot array`);
    assert.equal(actual.length, expected.length, `${name}: snapshot count`);
    expected.forEach((snapshot, i) => {
      const label = `${name}, step ${i + 1} (${steps[i].op})`;
      for (const [key, value] of Object.entries(snapshot)) {
        assert.deepStrictEqual(actual[i]?.[key], value, `${label}: ${key}`);
      }
    });
  }
}
