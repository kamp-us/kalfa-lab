import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { recover } from './recover.ts';

function history(t) {
  const dir = mkdtempSync(join(import.meta.dirname, 'follow-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const input = { revision: '2', body: 'original' };
const patch = { kind: 'patch', patch: 'done' };
const refused = { kind: 'refused', reason: 'unavailable' };

test('a keyed retry can itself stop repeatedly, with a fresh provider wrapper each time', t => {
  const dir = history(t);
  const use = { notebook: 'n', request: 'r', mode: 'keyed', input };
  const jobs = new Map();
  const events = [];
  function attempt(stop) {
    const exit = new Error('stop');
    const invoke = () => recover(dir, structuredClone(use), (arg, key) => {
      assert.deepEqual(arg, input);
      assert.ok(typeof key === 'string' && key.length > 0);
      events.push('call');
      if (!jobs.has(key)) jobs.set(key, jobs.size ? refused : patch);
      return { ...jobs.get(key) };
    }, point => {
      events.push(point);
      if (point === stop) throw exit;
    });
    if (stop) assert.throws(invoke, error => error === exit);
    else assert.deepEqual(invoke(), patch);
  }
  for (const stop of ['afterWork', 'beforeWork', 'afterWork', 'saved']) attempt(stop);
  attempt();
  assert.equal(jobs.size, 1);
  assert.deepEqual(events, ['beforeClaim', 'claimed', 'beforeWork', 'call', 'afterWork',
    'beforeWork', 'beforeWork', 'call', 'afterWork', 'beforeWork', 'call', 'afterWork', 'saved']);
});

test('history directory and sibling request mode vary independently of a pending manual use', t => {
  const a = history(t), b = history(t);
  const manual = { notebook: 'n', request: 'r', mode: 'manual', input };
  const sibling = { ...manual, request: 's', mode: 'repeatable' };
  const other = { ...manual, input: { ...input, body: 'other' } };
  const exit = new Error('stop');
  const never = () => assert.fail('unexpected work or callback');
  const noop = () => {};
  assert.throws(() => recover(a, manual, never, point => {
    if (point === 'claimed') throw exit;
  }), error => error === exit);
  assert.deepEqual(recover(b, other, () => ({ ...refused }), noop), refused);
  assert.deepEqual(recover(a, sibling, () => ({ ...patch }), noop), patch);
  assert.deepEqual(recover(a, manual, never, never), { kind: 'unknown' });
  assert.deepEqual(recover(b, other, never, never), refused);
  assert.deepEqual(recover(a, sibling, never, never), patch);
});
