import assert from 'node:assert/strict';

const success = { kind: 'success', value: true };

export async function check(run) {
  for (const [alias, target] of [['night', 'pr'], ['day', 'desk']]) {
    const op = `@${alias}:receive`;
    const args = '--id 41 --url local/41 --revision rev-41 --body "Check this"';
    const first = { id: '41', url: 'local/41', revision: 'rev-41', body: 'Check this' };
    const second = { id: '72', url: 'local/72', revision: 'rev-72', body: 'Fix this next' };
    const third = { id: '83', url: 'local/83', revision: 'rev-83', body: 'Inspect last change' };
    const submit = `${op} ${args}`;
    const invalid = alias === 'night' ? [
      `@pr:receive ${args}`,
      `@night:flag ${args}`,
      `${op} --id 41 --url local/41 --revision rev-41`,
      `${submit} --id 42`,
    ] : [
      `@desk:receive ${args}`,
      `@pr:receive ${args}`,
      `@night:receive ${args}`,
      `${submit} --extra unexpected`,
    ];
    const plan = [
      [{ call: invalid[0] }],
      [{ call: submit }, first],
      [{ call: invalid[1] }],
      [{ call: `${op} --body "Fix this next" --revision rev-72 --id 72 --url local/72` }, second],
      ['answers'],
      ['restart'],
      ['answers'],
      [{ call: invalid[2] }],
      [{ call: submit }, first],
      [{ call: invalid[3] }],
      [{ call: `${op} --url local/83 --body "Inspect last change" --id 83 --revision rev-83` }, third],
      ['answers'],
    ];
    const steps = plan.map(([step]) => step);
    const frames = await run({ alias, target, steps });
    assert.ok(Array.isArray(frames));
    assert.equal(frames.length, plan.length);
    const answers = [], attempts = [], events = [], verifications = [];
    for (const [i, [step, input]] of plan.entries()) {
      const frame = frames[i];
      const context = `${alias} step ${i + 1}`;
      if (input) {
        assert.deepEqual(frame.reply, success, context);
        assert.deepEqual(frame.atGate, { reply: success, completed: answers.length }, context);
        const request = frame.attempts[attempts.length].request;
        assert.equal(typeof request, 'string', context);
        assert.ok(!answers.some(a => a.request === request), context);
        attempts.push({ method: 'send', alias: target, request, input });
        answers.push({ actor: alias, operation: 'receive', request, input, reply: success });
        events.push({ alias: target, input });
        verifications.push({ revision: input.revision, problem: input.body, intent: 'fix', scope: 'src', repository: 'lab' });
      } else {
        assert.ok(!('atGate' in frame), context);
        if (step === 'answers') {
          assert.deepEqual(frame.reply, answers, context);
          const pending = new Map(answers.map(a => [a.request, a.input]));
          for (const { request } of frame.attempts.slice(attempts.length)) {
            assert.ok(pending.has(request), context);
            attempts.push({ method: 'lookup', alias: target, request, input: pending.get(request) });
            pending.delete(request);
          }
          assert.equal(pending.size, 0, context);
        } else if (step === 'restart') {
          assert.equal(frame.reply, null, context);
        } else {
          const { message, ...rest } = frame.reply;
          assert.equal(typeof message, 'string', context);
          assert.ok(message.length > 0, context);
          if ('column' in rest) {
            assert.equal(typeof rest.column, 'number', context);
            delete rest.column;
          }
          assert.deepEqual(rest, { kind: 'error' }, context);
        }
      }
      assert.deepEqual(frame.attempts, attempts, context);
      assert.deepEqual(frame.events, events, context);
      assert.deepEqual(frame.verifications, verifications, context);
    }
  }
}
