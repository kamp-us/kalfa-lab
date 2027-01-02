import assert from 'node:assert/strict';

export async function check(run) {
  const steps = [];
  const checks = [];
  const connections = new Map();
  const sends = [];
  const inbox = [];
  let notebook;

  function opaque(value) {
    assert.equal(typeof value, 'string');
    assert.ok(value.length > 0);
    return value;
  }

  function add(step, verify, delivery) {
    steps.push(step);
    checks.push(row => {
      assert.ok(row && typeof row === 'object');
      const { reply, sends: attempts, inbox: occurrences } = row;
      assert.ok(Array.isArray(attempts));
      assert.ok(Array.isArray(occurrences));
      verify(reply);
      if (delivery) {
        const attempt = attempts[sends.length];
        const occurrence = occurrences[inbox.length];
        notebook ??= opaque(attempt?.notebook);
        const request = opaque(attempt?.request);
        const id = opaque(occurrence?.id);
        assert.ok(!sends.some(send => send.request === request));
        assert.ok(!inbox.some(event => event.id === id));
        sends.push({ notebook, request, input: delivery });
        inbox.push({ id, data: delivery });
      }
      assert.deepEqual(row, { reply, sends, inbox });
    });
  }

  function save(client, book, id, text, delivered = false) {
    add({ client, text: `@${book}:save --text ${text}` }, reply => {
      assert.deepEqual(reply, { kind: 'saved', book, id, text });
    }, delivered && { id, text });
  }

  function connect(client, book) {
    add({ client, text: `on @${book}#saved -> @inbox:notify` }, reply => {
      if (connections.has(book)) {
        assert.deepEqual(reply, { kind: 'present', id: connections.get(book), author: 'local user' });
      } else {
        const id = opaque(reply?.id);
        assert.ok(![...connections.values()].includes(id));
        assert.deepEqual(reply, { kind: 'connected', id });
        connections.set(book, id);
      }
    });
  }

  function restart() {
    add({ op: 'restart' }, reply => assert.equal(reply, null));
  }

  save('b', 'mine', 7, 'old');
  save('a', 'can', 7, 'past');
  connect('a', 'mine');
  save('b', 'mine', 8, 'echo', true);
  add({ client: 'a', text: '@mine:archive --id 8' }, reply => {
    assert.deepEqual(reply, { kind: 'success', value: { edit: 41 } });
  });
  connect('b', 'mine');
  connect('b', 'can');
  connect('a', 'can');
  add({ client: 'b', text: 'on @mine#missing -> @inbox:notify' }, reply => {
    assert.equal(reply?.kind, 'error');
    opaque(reply?.message);
  });
  restart();
  save('a', 'can', 8, 'river', true);
  connect('b', 'mine');
  connect('a', 'can');
  save('a', 'mine', 9, 'echo', true);
  restart();
  save('b', 'mine', 10, 'echo', true);
  connect('a', 'mine');
  connect('b', 'can');

  const rows = await run(steps);
  assert.ok(Array.isArray(rows));
  assert.equal(rows.length, checks.length);
  checks.forEach((verify, i) => verify(rows[i]));
}
