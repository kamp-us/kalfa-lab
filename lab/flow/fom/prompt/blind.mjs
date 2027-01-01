import assert from 'node:assert/strict';

const mix = './exports/mix.wav';
const other = './exports/other.wav';
const open = client => [{ op: 'open', client }, null];
const close = client => [{ op: 'close', client }, null];
const restart = [{ op: 'restart' }, null];
const line = (client, text, reply = { kind: 'error' }) => [
  { op: 'line', client, text }, reply
];
const start = (client, book, rejected = false) => line(client,
  `remind with { book: @${book} } as today`,
  rejected ? undefined : { kind: 'started', alias: 'today', book });
const save = (client, book, text, id) => line(client,
  `@${book}:save --text "${text}"`,
  id === undefined ? { kind: 'refused', error: 'InvalidNote' }
    : { kind: 'saved', book, id, text });
// Omit ids only for ignored scans. Expected IDs are independent of the row model.
const scan = (path, ids) => [{ op: 'scan', path }, null, ids];

async function room(run, book, script) {
  const observations = await run(script.map(([step]) => ({ ...step })));
  assert.ok(Array.isArray(observations));
  assert.equal(observations.length, script.length);
  const rows = [];
  const reviews = [];
  const reports = [];
  const changes = new Set();
  for (const [i, [step, expected, ids]] of script.entries()) {
    const tag = `${book} step ${i + 1}: ${step.text ?? step.path ?? step.op}`;
    const actual = observations[i];
    if (expected === null) {
      assert.equal(actual.reply, null, tag);
    } else {
      for (const [key, value] of Object.entries(expected)) {
        assert.equal(actual.reply[key], value, `${tag} reply.${key}`);
      }
      if (expected.kind === 'saved' && expected.book === book) {
        rows.push({ id: expected.id, text: expected.text });
      }
    }
    assert.ok(Array.isArray(actual.reviews) && Array.isArray(actual.reports), tag);
    if (ids !== undefined) {
      const change = actual.reviews[reviews.length]?.change;
      assert.ok(typeof change === 'string' && change.length > 0 && !changes.has(change), tag);
      changes.add(change);
      reviews.push({ path: step.path, change, notes: rows.slice() });
      reports.push({ path: step.path, change, ids });
    }
    assert.deepEqual(actual.reviews.map(({ path, change, notes }) => ({
      path, change, notes: notes.map(({ id, text }) => ({ id, text }))
    })), reviews, `${tag} reviews`);
    assert.deepEqual(actual.reports.map(({ path, change, ids }) => ({ path, change, ids })),
      reports, `${tag} reports`);
  }
}

export async function check(run) {
  const duplicate = `${mix}: private take`;
  await room(run, 'mine', [
    open('a'), open('b'), start('a', 'mine'),
    start('a', 'mine', true), start('b', 'can', true),
    save('b', 'mine', '   '),
    save('a', 'mine', duplicate, 7),
    save('b', 'can', `${mix}: shared take`, 7),
    scan(mix, [7]), close('a'),
    save('b', 'mine', `${other}: second track`, 8),
    save('b', 'mine', duplicate, 9),
    scan('./exports/sub/mix.wav'), close('b'),
    scan(other, [8]), restart, scan(mix, [7, 9])
  ]);

  await room(run, 'can', [
    open('b'), start('b', 'can'), open('a'),
    line('a', '@missing:save --text "not a note"'),
    line('b', '@can:missing --text "not a note"'),
    save('a', 'can', ''),
    save('b', 'mine', `${other}: private version`, 7),
    save('a', 'can', `${other}: shared version`, 7),
    save('b', 'can', `${other}.bak: not a match`, 8),
    scan(other, [7]), scan('./elsewhere/other.wav'),
    close('a'), close('b'), restart, open('a'),
    save('a', 'can', `later ${mix}: not a prefix`, 9),
    scan(mix, []), close('a'), scan(other, [7])
  ]);
}
