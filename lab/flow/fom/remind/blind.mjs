import assert from 'node:assert/strict';

const a = './exports/a.wav';
const b = './exports/A.wav';
const r = './renders/a.wav';
const s = './renders/take-2.wav';
const scan = (path, change, cut) => ({ op: 'scan', path, change, ...(cut ? { cut } : {}) });
const archive = (book, id) => ({ op: 'archive', book, id });
const add = (book, text) => ({ op: 'add', book, text });
const inspect = { op: 'inspect' }, restart = { op: 'restart' };
const offline = { op: 'offline' }, online = { op: 'online' };

const cases = [
  {
    name: 'same path across both crash boundaries', chosen: 'mine',
    books: { mine: [`${a}:old`, `${b}:other`, `${a}:`, `${a}:old`], can: [`${a}:wrong`] },
    steps: [inspect, scan(a, 'x1', 'mapped'), inspect, archive('mine', 7),
      add('mine', `${a}:new`), restart, scan(a, 'x10', 'answered'),
      archive('mine', 11), add('mine', `${b}:late`), inspect, restart, restart],
  },
  {
    name: 'offline FIFO survives reopen', chosen: 'can', dir: './renders',
    aliases: ['ledger', 'clips', 'digest'],
    books: { mine: [`${r}:bait`], can: [`${s}:`, `${r}:one`, `${r}:two`] },
    steps: [offline, scan(r, 'z9'), scan(a, 'skip'), scan(s, 'a1'),
      add('mine', `${s}:bait`), restart, inspect, online, restart],
  },
  {
    name: 'private reports survive recovery', chosen: 'can', forward: false,
    books: { mine: [], can: [`${b}:yes`, `${a}.bak:no`] },
    steps: [scan(a, 'x1', 'answered'), add('can', `${a}:now`), restart,
      scan(b, 'x2', 'mapped'), archive('can', 7), restart, scan(a, 'x3'), restart],
  },
  {
    name: 'empty online differs from unavailable; repeat file', chosen: 'can',
    books: { mine: [`${a}:wrong`], can: [] },
    steps: [offline, scan(a, '20'), scan(a, '3'), online, add('can', `${a}:`),
      scan(a, '4'), scan(r, '5')],
  },
  {
    name: 'literal prefix, holes and independent bindings', chosen: 'mine',
    aliases: ['journal', 'incoming', 'summary'], dir: './renders',
    books: { mine: [` ${r}:`, `${r} :no`, `${r}::`, `${r}`, './renders/axwav:no',
      `${r}:twice`, `${r}:twice`, `${s}:keep`], can: [`${r}:bait`] },
    steps: [scan(a, 'x1'), scan(r, 'x10'), archive('mine', 13),
      add('mine', `${r}:last`), scan(r, 'x11'), scan(s, 'x12')],
  },
];

function program({ aliases = ['book', 'files', 'report'], chosen, dir = './exports', forward = true }) {
  const [book, files, report] = aliases;
  return {
    source: `from . use watch, brief
use @${book}

watch --path "${dir}" as ${files}
brief as ${report}

${forward ? `events reported @${report}#reported\n\n` : ''}on @${files}#scanned (
  -> { path: .path, change: .change, notes: @${book}.active }
  -> @${report}:review
)
`,
    start: `remind with { ${book}: @${chosen} } as today`,
  };
}

// Logical history only: an unanswered job is either queued or has a frozen
// exchange. A mapped cut leaves no exchange to recover.
function expected({ chosen, books, steps, dir = './exports', forward = true }) {
  const rows = books[chosen].map((text, i) => ({ id: i + 7, text }));
  const queue = [];
  const log = { reads: [], saved: [], sends: [], lookups: [], inputs: [],
    replies: [], reports: [], public: [] };
  let closed = false;
  function drain(cut) {
    while (!closed && queue.length) {
      const job = queue[0];
      const { path, change } = job;
      if (job.request) {
        log.lookups.push(job.request);
      } else {
        const notes = rows.filter(Boolean);
        log.reads.push({ book: chosen, change, notes });
        if (cut === 'mapped') return;
        job.request = { path, change, notes };
        for (const channel of ['saved', 'sends', 'inputs']) log[channel].push(job.request);
        const matches = notes.filter(row => row.text.startsWith(path + ':'));
        job.reply = { path, change, notes: matches };
        job.report = { path, change, ids: matches.map(row => row.id) };
        log.reports.push(job.report);
        if (cut === 'answered') return;
      }
      log.replies.push(job.reply);
      if (forward) log.public.push(job.report);
      queue.shift();
    }
  }
  return steps.map(({ op, book, text, id, path, change, cut }) => {
    let exit = null;
    if (op === 'offline') closed = true;
    if (op === 'online') closed = false;
    if (op === 'online' || op === 'restart') drain();
    if (op === 'archive' && book === chosen) rows[id - 7] = null;
    if (op === 'add' && book === chosen) rows.push({ id: rows.length + 7, text });
    if (op === 'scan' && path.slice(0, path.lastIndexOf('/')) === dir) {
      queue.push({ path, change });
      drain(cut);
      if (cut) exit = cut === 'mapped' ? 71 : 72;
    }
    return structuredClone({ pending: queue.map(job => job.change), ...log, exit });
  });
}

export async function check(run) {
  for (const test of cases) {
    const want = expected(test);
    let got;
    try {
      got = await run(structuredClone({ ...program(test), books: test.books, steps: test.steps }));
    } catch (error) {
      assert.fail(`${test.name}: run rejected: ${String(error)}`);
    }
    assert.ok(Array.isArray(got), `${test.name}: expected snapshot array`);
    assert.equal(got.length, want.length, `${test.name}: snapshot count`);
    for (const [i, snapshot] of want.entries()) {
      assert.deepStrictEqual(got[i], snapshot, `${test.name}: step ${i + 1} (${test.steps[i].op})`);
    }
  }
}
