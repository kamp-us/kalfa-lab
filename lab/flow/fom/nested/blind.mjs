import assert from 'node:assert/strict';

const success = { kind: 'success', value: true };

export async function check(run) {
  for (const [alias, target, scopes] of [
    ['desk', 'night', { night: 'src', day: 'docs' }],
    ['queue', 'day', { night: 'docs', day: 'src' }],
  ]) {
    const other = alias === 'desk' ? 'queue' : 'desk';
    const submit = `@${alias}:submit`;
    const args = '--id 41 --url local/41 --revision abc --body "Fix this"';
    const first = { id: '41', url: 'local/41', revision: 'abc', body: 'Fix this' };
    const repeat = { call: `${submit} ${args}`, input: first };
    const history = [
      { call: `@night:receive ${args}` },
      repeat,
      { call: `@day:receive ${args}` },
      { call: `${submit} --body "Update tests" --revision def --id 72 --url local/72`,
        input: { id: '72', url: 'local/72', revision: 'def', body: 'Update tests' } },
      { call: alias === 'desk' ? `@pr:receive ${args}` : `@${other}:submit ${args}` },
      repeat,
      { call: alias === 'desk' ? `${submit} --id 41 --url local/41 --revision abc` : `@${alias}:receive ${args}` },
      { call: `${submit} --revision ghi --url local/98 --body "Check again" --id 98`,
        input: { id: '98', url: 'local/98', revision: 'ghi', body: 'Check again' } },
      'answers',
      'restart',
      { call: `${submit} ${args} ${alias === 'desk' ? '--id 89' : '--extra value'}` },
      'answers',
    ];
    const steps = history.map(step => typeof step === 'string' ? step : { call: step.call });
    const frames = await run({ alias, target, scopes: { ...scopes }, steps });
    assert.ok(Array.isArray(frames));
    assert.equal(frames.length, history.length);

    const attempts = [], events = [], patches = [], checks = [], answers = [];
    const sends = new Map();
    for (const [index, step] of history.entries()) {
      const frame = frames[index];
      let reply = null;
      if (step === 'answers') {
        const remaining = new Map(sends);
        for (const attempt of frame.attempts.slice(attempts.length)) {
          assert.ok(remaining.has(attempt.request));
          attempts.push({ ...remaining.get(attempt.request), method: 'lookup' });
          remaining.delete(attempt.request);
        }
        assert.equal(remaining.size, 0);
        assert.ok(Array.isArray(frame.reply));
        assert.equal(frame.reply.length, events.length);
        for (let i = answers.length; i < events.length; i++) {
          const { request } = frame.reply[i];
          assert.equal(typeof request, 'string');
          assert.ok(!answers.some(answer => answer.request === request));
          answers.push({ actor: alias, operation: 'submit', request, input: events[i].input, reply: success });
        }
        reply = answers;
      } else if (step.input) {
        reply = success;
        const { input } = step;
        const { request } = frame.attempts[attempts.length];
        assert.equal(typeof request, 'string');
        assert.ok(!sends.has(request));
        const send = { method: 'send', child: target, request, input };
        sends.set(request, send);
        attempts.push(send);
        events.push({ child: target, input });
        const patch = { revision: input.revision, problem: input.body, intent: 'fix', scope: scopes[target] };
        patches.push({ child: target, input: patch });
        checks.push({ child: target, input: { ...patch, repository: 'ink' } });
      } else if (step !== 'restart') {
        const { message } = frame.reply;
        assert.equal(typeof message, 'string');
        assert.ok(message.length > 0);
        reply = { kind: 'error', message };
        if (Object.hasOwn(frame.reply, 'column')) {
          assert.equal(typeof frame.reply.column, 'number');
          reply.column = frame.reply.column;
        }
      }
      assert.deepEqual(frame, { reply, attempts, events, patches, checks });
    }
  }
}
