import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { openInbox } from './inbox.mjs';

const target = '../A/\0receiver';
function request(id, recipient = target, sender = 'sender', number = 7, text = 'abc') {
  return { recipient, sender, id, input: { note: { number, text } } };
}

function setup(t) {
  const dir = mkdtempSync('./builder-');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return (recipient = target) => openInbox(dir, recipient);
}

test('accept survives reopen and finish advances only the FIFO head', t => {
  const open = setup(t);
  let box = open();
  const first = request('z'), second = request('a');
  assert.equal(box.finish('z'), false);
  assert.equal(box.accept(first), 'accepted');
  box = open();
  assert.deepEqual(box.pending(), [first]);
  assert.equal(box.accept(second), 'accepted');
  assert.equal(box.finish('a'), false);
  assert.equal(box.finish('missing'), false);
  box = open();
  assert.deepEqual(box.pending(), [first, second]);
  assert.equal(box.finish('z'), true);
  assert.equal(box.finish('z'), false);
  box = open();
  assert.deepEqual(box.pending(), [second]);
  assert.equal(box.finish('a'), true);
  assert.deepEqual(open().pending(), []);
});

test('identity and conflicts survive completion and reopen', t => {
  const open = setup(t);
  let box = open();
  const original = request('__proto__');
  const { id, sender, recipient } = original;
  function check() {
    assert.equal(box.accept({ input: { note: { text: 'abc', number: 7 } }, id, sender, recipient }), 'known');
    assert.equal(box.accept(request(id, recipient, 'Sender')), 'conflict');
    assert.equal(box.accept(request(id, recipient, sender, -8)), 'conflict');
    assert.equal(box.accept(request(id, recipient, sender, 7, 'ABC')), 'conflict');
    assert.equal(box.accept(original), 'known');
  }
  assert.equal(box.accept(original), 'accepted');
  check();
  assert.deepEqual(box.pending(), [original]);
  assert.equal(box.finish(id), true);
  box = open();
  check();
  assert.deepEqual(box.pending(), []);
});

test('opaque recipient scoping precedes id comparison', t => {
  const open = setup(t);
  const a = request('a/b'), b = request('a/b', target.toLowerCase(), 'other');
  let box = open();
  assert.equal(box.accept(b), 'wrong');
  assert.equal(box.accept(a), 'accepted');
  assert.equal(box.accept(b), 'wrong');
  box = open(b.recipient);
  assert.deepEqual(box.pending(), []);
  assert.equal(box.accept(b), 'accepted');
  assert.deepEqual(open().pending(), [a]);
  assert.deepEqual(open(b.recipient).pending(), [b]);
});

test('caller and pending snapshots do not alias inbox records', t => {
  const open = setup(t);
  const box = open();
  const source = request('x');
  assert.equal(box.accept(source), 'accepted');
  assert.deepEqual(source, request('x'));
  source.input.note.text = 'changed';
  const view = box.pending();
  assert.deepEqual(view, [request('x')]);
  view[0].input.note.number = 0;
  view.pop();
  assert.deepEqual(box.pending(), [request('x')]);
  assert.equal(box.accept(request('x')), 'known');
  assert.deepEqual(open().pending(), [request('x')]);
});
