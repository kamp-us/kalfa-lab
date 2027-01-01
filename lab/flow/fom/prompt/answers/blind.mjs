import assert from 'node:assert/strict';

function freeze(value) {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

function opaque(value) {
  assert.equal(typeof value, 'string');
  assert.ok(value.length > 0);
  return value;
}

async function probe(run, steps) {
  const rows = freeze(await run(structuredClone(steps)));
  assert.ok(Array.isArray(rows));
  assert.equal(rows.length, steps.length);
  const makeBook = () => ({ next: 7, notes: [] });
  const books = { mine: makeBook(), can: makeBook() };
  const identities = new Set();
  const requests = new Set();
  const calls = [], saved = [], history = [];

  for (const [i, step] of steps.entries()) {
    const { op, book, text } = step;
    const target = books[book];
    let reply = null;
    switch (op) {
      case 'save': {
        const send = rows[i].calls[calls.length];
        const request = opaque(send.request);
        assert.ok(!requests.has(request), `reused request at step ${i + 1}`);
        requests.add(request);
        if (target.identity === undefined) {
          target.identity = opaque(send.notebook);
          assert.ok(!identities.has(target.identity), 'books share an identity');
          identities.add(target.identity);
        }
        const notebook = target.identity;
        const input = { book, notebook, request, text };
        calls.push({ method: 'send', ...input });
        if (text === '') {
          reply = { kind: 'refused', error: 'InvalidNote' };
        } else {
          const id = target.next++;
          target.notes.push({ id, text });
          saved.push({ notebook, id, text });
          reply = { kind: 'saved', book, id, text };
        }
        history.push({ input, answer: { book, text, request, reply } });
        if (step.lose) reply = null;
        break;
      }
      case 'answers': {
        // Only the displayed history is ordered. Compare this batch as a set
        // of complete calls, with a separate count to reject duplicates.
        const batch = rows[i].calls.slice(calls.length);
        const expected = history.map(({ input }) => ({ method: 'lookup', ...input }));
        assert.equal(batch.length, expected.length, `step ${i + 1}: lookup count`);
        assert.deepEqual(new Set(batch), new Set(expected), `step ${i + 1}: lookups`);
        calls.push(...batch);
        reply = history.map(({ answer }) => answer);
        break;
      }
      case 'search':
        reply = { kind: 'found', book, notes: target.notes.filter(n => n.text.includes(text)) };
        break;
      case 'archive':
        target.notes = target.notes.filter(n => n.id !== step.id);
        break;
      case 'swap':
        [books.mine, books.can] = [books.can, books.mine];
        break;
      case 'restart': break;
      default: assert.fail(`unexpected step ${op}`);
    }
    assert.deepEqual(rows[i], { reply, calls, saved }, `step ${i + 1}: ${op}`);
  }
}

export async function check(run) {
  const text = 'Blue  notebook';
  await probe(run, [
    { op: 'save', book: 'mine', text, lose: true },
    { op: 'save', book: 'mine', text },
    { op: 'save', book: 'mine', text: '' },
    { op: 'save', book: 'can', text },
    { op: 'restart' },
    { op: 'search', book: 'mine', text: 'note' },
    { op: 'answers' },
    { op: 'archive', book: 'mine', id: 7 },
    { op: 'search', book: 'mine', text: 'note' },
    { op: 'answers' },
    { op: 'save', book: 'mine', text },
    { op: 'restart' },
    { op: 'answers' },
    { op: 'search', book: 'mine', text: 'note' },
  ]);
  await probe(run, [
    { op: 'answers' },
    { op: 'save', book: 'mine', text: 'first mine', lose: true },
    { op: 'save', book: 'can', text: 'first can' },
    { op: 'swap' },
    { op: 'answers' },
    { op: 'save', book: 'mine', text: 'second mine' },
    { op: 'save', book: 'can', text: 'second can', lose: true },
    { op: 'answers' },
    { op: 'swap' },
    { op: 'answers' },
  ]);
}
