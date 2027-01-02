import assert from 'node:assert/strict';

const success = { kind: 'success', value: true };

function history(alias, target) {
  const first = { id: '41', url: 'local/41', revision: 'rev-41', body: 'Check this' };
  const second = { id: '72', url: 'local/72', revision: 'rev-72', body: 'Fix this next' };
  const fields = '--id 41 --url local/41 --revision rev-41 --body "Check this"';
  const receive = `@${alias}:receive`;
  const submit = { call: `${receive} ${fields}`, input: first };
  const other = { call: `${receive} --body "Fix this next" --revision rev-72 --id 72 --url local/72`, input: second };
  const night = alias === 'night';
  return [
    { call: `@${target}:receive ${fields}` },
    submit,
    { call: `@${alias}:flag ${fields}` },
    { call: night ? `${receive} --id 41 --url local/41 --revision rev-41` : `${receive} ${fields} --id 72` },
    night ? other : submit,
    'answers',
    'restart',
    { call: `@${night ? 'day' : 'night'}:receive ${fields}` },
    { call: `@${target === 'pr' ? 'desk' : 'pr'}:receive ${fields}` },
    { call: night ? `${receive} ${fields} --extra bad` : `${receive} --id 41 --url local/41 --body "Check this"` },
    night ? submit : other,
    'answers',
  ];
}

function inspect(frames, plan, alias, target) {
  assert.ok(Array.isArray(frames));
  assert.equal(frames.length, plan.length);
  const answers = [], attempts = [], events = [], verifications = [];
  const requests = new Map();
  for (const [i, step] of plan.entries()) {
    const frame = frames[i];
    const expected = { reply: null, attempts, events, verifications };
    if (step === 'answers') {
      expected.reply = answers;
      // Preserve the observed order of this batch only after matching it bijectively.
      const remaining = new Map(requests);
      for (const attempt of frame.attempts.slice(attempts.length)) {
        const { request } = attempt;
        assert.ok(remaining.has(request));
        attempts.push({ method: 'lookup', alias: target, request, input: remaining.get(request) });
        remaining.delete(request);
      }
      assert.equal(remaining.size, 0);
    } else if (step.input) {
      const { input } = step;
      const { request } = frame.attempts[attempts.length];
      assert.equal(typeof request, 'string');
      assert.ok(!requests.has(request));
      requests.set(request, input);
      attempts.push({ method: 'send', alias: target, request, input });
      answers.push({ actor: alias, operation: 'receive', request, input, reply: success });
      events.push({ alias: target, input });
      expected.reply = success;
      expected.atGate = { reply: success, completed: verifications.length };
      verifications.push({ revision: input.revision, problem: input.body, intent: 'fix', scope: 'src', repository: 'lab' });
    } else if (step !== 'restart') {
      const { message, column } = frame.reply;
      assert.equal(typeof message, 'string');
      assert.ok(message.length > 0);
      expected.reply = { kind: 'error', message };
      if (Object.hasOwn(frame.reply, 'column')) {
        assert.equal(typeof column, 'number');
        expected.reply.column = column;
      }
    }
    assert.deepEqual(frame, expected);
  }
}

export async function check(run) {
  for (const [alias, target] of [['night', 'pr'], ['day', 'desk']]) {
    const plan = history(alias, target);
    const steps = plan.map(step => typeof step === 'string' ? step : { call: step.call });
    const frames = await run({ alias, target, steps });
    inspect(frames, plan, alias, target);
  }
}
