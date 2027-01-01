import assert from 'node:assert/strict';

function script(audit, reverse, forward, rename) {
  const review = `on @files#scanned (
  -> { path: .path, change: .change, notes: @book.active }
  -> @report:review
)`;
  const record = `on @files#scanned (
  -> @log:record
)`;
  const blocks = audit ? [review, record] : [review];
  if (reverse) blocks.reverse();
  const source = `from . use watch, brief${audit ? ', audit' : ''}
use @book

watch --path "./exports" as files
brief as report${audit ? '\naudit as log' : ''}

${forward ? 'events reported @report#reported\n\n' : ''}${blocks.join('\n\n')}
`;
  return rename ? source.replace(/\bfiles\b/g, 'clips').replace(/\breport\b/g, 'digest').replace(/\blog\b/g, 'ledger') : source;
}

const mix = './exports/mix.wav';
const take = './exports/take.wav';

// Expectations use the known final notes for each fixture, not a replay of book operations.
function history(book, route) {
  const long = book === 'can';
  const audit = route !== 'solo';
  const reverse = route === 'first';
  const forward = !(long && reverse);
  const source = script(audit, reverse, forward, long && reverse);
  const start = `remind with { book: @${book} } as today`;
  const original = `${mix}: old`;
  const keep = `${take}: keep`;
  const extra = `${mix}: new`;
  const books = long ? { mine: [original, keep], can: [original, keep] }
                     : { mine: [original], can: [`${take}: other`] };
  const notes = long ? [{ id: 8, text: keep }, { id: 9, text: extra }] : [];
  const scan = (path, n, cut) => ({ op: 'scan', path, change: `${book}-${route}-${n}`,
    ...(audit && cut ? { cut } : {}) });
  const restart = { op: 'restart' };
  const steps = [
    { op: 'offline' }, scan(mix, 1, long ? 'audit-answered' : 'audit-done'), restart,
    { op: 'archive', book, id: 7 },
    ...(long ? [{ op: 'add', book, text: extra }, scan(take, 2, 'audit-done'), restart, restart] : []),
    { op: 'online' }, scan(mix, long ? 3 : 2)
  ];
  return { request: { source, start, books, steps }, book, audit, forward, notes };
}

function expected({ request, book, audit, forward, notes }) {
  const state = { pending: [], reads: [], inputs: [], public: [], auditSends: [], auditLookups: [], audit: [], exit: null };
  const waiting = [];
  let lookup;
  let online = false;
  function review(event) {
    state.reads.push({ book, change: event.change, notes });
    state.inputs.push({ ...event, notes });
    if (forward) {
      const ids = notes.filter(note => note.text.startsWith(event.path + ':')).map(note => note.id);
      state.public.push({ ...event, ids });
    }
  }
  return request.steps.map(step => {
    state.exit = null;
    if (step.op === 'scan') {
      const event = { path: step.path, change: step.change };
      if (audit) {
        state.auditSends.push(event);
        state.audit.push(event);
        if (step.cut === 'audit-answered') {
          state.exit = 74;
          lookup = event;
        } else if (step.cut === 'audit-done') state.exit = 73;
      }
      if (online) review(event);
      else waiting.push(event);
    } else if (step.op === 'restart' && lookup) {
      state.auditLookups.push(lookup);
      lookup = undefined;
    } else if (step.op === 'online') {
      online = true;
      waiting.splice(0).forEach(review);
    }
    state.pending = waiting.map(event => event.change);
    return structuredClone(state);
  });
}

export async function check(run) {
  for (const book of ['can', 'mine']) {
    for (const route of ['solo', 'last', 'first']) {
      const fixture = history(book, route);
      const snapshots = expected(fixture);
      const actual = await run(fixture.request);
      assert.ok(Array.isArray(actual));
      assert.equal(actual.length, snapshots.length, `${book}/${route} snapshot count`);
      snapshots.forEach((want, i) => {
        for (const [field, value] of Object.entries(want)) {
          assert.deepStrictEqual(actual[i][field], value, `${book}/${route} step ${i + 1}: ${field}`);
        }
      });
    }
  }
}
