import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { recover } from './recover.ts';

const fresh = ['beforeClaim', 'claimed', 'beforeWork', 'provider', 'afterWork', 'saved'];
const retry = fresh.slice(2);
const patch = { kind: 'patch', patch: 'first result' };
const refused = { kind: 'refused', reason: 'not available' };
const unknown = { kind: 'unknown' };
const conflict = { kind: 'conflict' };

function use(mode, notebook = 'book', request = '007') {
  return { notebook, request, mode, input: { revision: '01', body: 'x:y/z' } };
}

function history(t) {
  const directory = mkdtempSync(join(import.meta.dirname, 'blind-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const keys = new Map();
  const jobs = new Map();
  const meter = { calls: 0, dollars: 0 };
  let current;

  function record(event) {
    current.events.push(event);
    if (event === current.stop) throw current.exit;
  }

  function provider(input, key) {
    const { expected, answer } = current;
    meter.calls++;
    assert.deepEqual(input, expected.input);
    let result = answer;
    if (expected.mode === 'keyed') {
      assert.equal(typeof key, 'string');
      assert.ok(key.length > 0);
      const id = JSON.stringify([expected.notebook, expected.request]);
      if (keys.has(id)) assert.equal(key, keys.get(id));
      else {
        assert.ok(!jobs.has(key), 'distinct identities shared a provider job');
        keys.set(id, key);
        jobs.set(key, { ...answer });
        meter.dollars += 20;
      }
      result = jobs.get(key);
    } else {
      assert.equal(key, undefined);
      if (expected.mode === 'manual') meter.dollars += 20;
    }
    record('provider'); // A lost reply occurs after the job and charge.
    return { ...result };
  }

  function run(request, trace, result, answer = patch, stop) {
    const arg = structuredClone(request);
    current = { expected: request, answer, stop, events: [], exit: new Error('exit') };
    const invoke = () => recover(directory, arg, provider, record);
    let actual;
    if (stop) assert.throws(invoke, error => error === current.exit);
    else {
      actual = invoke();
      assert.deepEqual(actual, result);
    }
    assert.deepEqual(current.events, trace);
    arg.input.body = 'caller changed body';
    arg.input.revision = 'changed';
    arg.request = 'changed';
    if (actual?.kind === 'patch') Reflect.set(actual, 'patch', 'caller changed patch');
    if (actual?.kind === 'refused') Reflect.set(actual, 'reason', 'caller changed reason');
  }

  function interrupt(request, stop, answer) {
    run(request, fresh.slice(0, fresh.indexOf(stop) + 1), undefined, answer, stop);
  }
  return { run, interrupt, meter };
}

for (const mode of ['repeatable', 'keyed', 'manual']) {
  test(`${mode}: recover at each claim, work and save boundary`, t => {
    for (const stop of ['beforeClaim', 'claimed', 'beforeWork', 'afterWork', 'saved']) {
      const { run, interrupt, meter } = history(t);
      const request = use(mode);
      interrupt(request, stop, refused);
      const worked = stop === 'afterWork' || stop === 'saved';
      assert.equal(meter.calls, Number(worked));
      if (stop === 'beforeClaim') {
        request.input.body = 'different unclaimed input';
        run(request, fresh, patch);
        if (mode === 'manual') run(request, [], patch, refused);
      } else if (stop === 'saved') {
        run(request, [], refused);
      } else if (mode === 'manual') {
        run(request, [], unknown);
        if (worked) run(request, [], unknown);
      } else {
        const expected = worked && mode === 'keyed' ? refused : patch;
        run(request, retry, expected);
        if (worked) run(request, [], expected, refused);
      }
      const calls = mode === 'manual' ? Number(worked || stop === 'beforeClaim')
        : stop === 'afterWork' ? 2 : 1;
      assert.deepEqual(meter, { calls, dollars: mode === 'repeatable' || !calls ? 0 : 20 });
    }
  });
}

test('lost provider reply preserves the pending claim through conflicts and retries', t => {
  for (const mode of ['repeatable', 'keyed', 'manual']) {
    const { run, interrupt, meter } = history(t);
    const request = use(mode);
    interrupt(request, 'provider', patch);
    const changed = structuredClone(request);
    if (mode === 'manual') changed.mode = 'repeatable';
    if (mode === 'keyed') changed.input.revision = '1';
    if (mode === 'repeatable') changed.input.body = 'x:y/z!';
    run(changed, [], conflict);
    const expected = mode === 'manual' ? unknown : mode === 'keyed' ? patch : refused;
    run(request, mode === 'manual' ? [] : retry, expected, refused);
    run(request, [], expected);
    assert.deepEqual(meter, {
      calls: mode === 'manual' ? 1 : 2,
      dollars: mode === 'repeatable' ? 0 : 20,
    });
  }
});

test('interleaved identities with identical input keep separate keys and saved answers', t => {
  const { run, interrupt, meter } = history(t);
  const requests = [['a', 'b/c'], ['a/b', 'c'], ['a', '007'], ['a', '7'], ['A', '007']]
    .map(([book, id]) => use('keyed', book, id));
  const answers = requests.map((_, i) => ({ kind: 'patch', patch: `job ${i}` }));
  interrupt(requests[0], 'afterWork', answers[0]);
  for (let i = 1; i < requests.length; i++) run(requests[i], fresh, answers[i], answers[i]);
  const saved = requests[2];
  run({ ...saved, mode: 'manual' }, [], conflict);
  run({ ...saved, input: { ...saved.input, revision: '1' } }, [], conflict);
  run({ ...saved, input: { ...saved.input, body: 'X:y/z' } }, [], conflict);
  for (const [i, { notebook, request, mode, input: { body, revision } }] of requests.entries()) {
    run({ input: { body, revision }, mode, request, notebook }, i === 0 ? retry : [], answers[i], refused);
  }
  assert.deepEqual(meter, { calls: 6, dollars: 100 });
});
