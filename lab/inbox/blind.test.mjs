import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { openInbox } from './inbox.mjs';

function setup(t) {
  const dir = mkdtempSync(`${process.cwd()}/blind-inbox-`);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return (recipient = 'Box') => openInbox(dir, recipient);
}
function req(id, recipient = 'Box', sender = 'Alice', number = 7, text = 'abc') {
  return { recipient, sender, id, input: { note: { number, text } } };
}

test('accept survives immediate reopen; only the oldest pending ID can finish', t => {
  const open = setup(t);
  let box = open();
  const batch = [req('z'), req('10'), req('2', 'Box', 'Bob', -16)];
  for (const r of batch) assert.equal(box.accept(r), 'accepted');
  box = open();
  assert.deepEqual(box.pending(), batch);
  assert.equal(box.finish('missing'), false);
  assert.equal(box.finish('10'), false);
  assert.deepEqual(box.pending(), batch);
  assert.equal(box.finish('z'), true);
  assert.equal(box.finish('z'), false);
  box = open();
  assert.deepEqual(box.pending(), batch.slice(1));
  assert.equal(box.finish('10'), true);
  assert.equal(box.finish('2'), true);
  assert.equal(box.finish('2'), false);
  assert.deepEqual(open().pending(), []);
});

test('repeat identity and conflicts survive completion without requeueing', t => {
  const open = setup(t);
  let box = open();
  assert.equal(box.accept(req('key')), 'accepted');
  for (const done of [false, true]) {
    if (done) assert.equal(box.finish('key'), true);
    box = open();
    const reordered = { id: 'key', input: { note: { text: 'abc', number: 7 } },
      sender: 'Alice', recipient: 'Box' };
    assert.equal(box.accept(reordered), 'known');
    assert.equal(box.accept(req('key', 'Box', 'alice')), 'conflict');
    assert.equal(box.accept(req('key', 'Box', 'Alice', 0)), 'conflict');
    assert.equal(box.accept(req('key', 'Box', 'Alice', 7, 'ABC')), 'conflict');
    assert.equal(box.accept(req('key')), 'known');
    assert.deepEqual(box.pending(), done ? [] : [req('key')]);
  }
});

test('routing precedes deduplication and opaque keys stay isolated', t => {
  const open = setup(t);
  const a = req('__proto__', 'A/B'), b = req('__proto__', 'a/b', 'Bob');
  let box = open(a.recipient);
  assert.equal(box.accept(b), 'wrong');
  assert.equal(box.accept(a), 'accepted');
  assert.equal(box.accept(b), 'wrong');
  box = open(b.recipient);
  assert.deepEqual(box.pending(), []);
  assert.equal(box.accept(b), 'accepted');
  assert.equal(box.accept(req('x/y', b.recipient)), 'accepted');
  assert.deepEqual(box.pending(), [b, req('x/y', b.recipient)]);
  assert.equal(box.finish(b.id), true);
  box = open(a.recipient);
  assert.deepEqual(box.pending(), [a]);
  assert.equal(box.accept(a), 'known');
  assert.deepEqual(open(b.recipient).pending(), [req('x/y', b.recipient)]);
});

test('caller and pending snapshots do not share mutable records', t => {
  const open = setup(t), box = open(), original = req('X');
  assert.equal(box.accept(original), 'accepted');
  assert.deepEqual(original, req('X'));
  original.input.note.number = 100;
  assert.equal(box.accept(req('x')), 'accepted');
  const snapshot = box.pending();
  assert.deepEqual(snapshot, [req('X'), req('x')]);
  snapshot[0].input.note.text = 'changed';
  snapshot[1].sender = 'changed';
  snapshot.pop();
  assert.deepEqual(box.pending(), [req('X'), req('x')]);
  assert.equal(box.accept(req('X')), 'known');
  assert.deepEqual(open().pending(), [req('X'), req('x')]);
});
