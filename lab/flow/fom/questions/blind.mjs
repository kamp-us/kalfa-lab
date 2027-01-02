import assert from 'node:assert/strict';

function opaque(value, seen, label) {
  assert.ok(typeof value === 'string' && value.length > 0, label);
  assert.ok(!seen.has(value), `reused ${label}`);
  seen.add(value);
  return value;
}

function verify({ alias, target, steps }, frames) {
  assert.ok(Array.isArray(frames));
  assert.equal(frames.length, steps.length);
  const ids = new Set(), changes = new Set(), sends = new Set(), requests = new Set();
  const questions = [], open = [], attempts = [], applied = [], history = [];
  const address = { actor: alias, operation: 'resolve' };

  for (const [i, step] of steps.entries()) {
    const frame = frames[i];
    const where = `${alias} step ${i}: ${JSON.stringify(step)}`;
    assert.ok(frame && Array.isArray(frame.open) && Array.isArray(frame.attempts), where);
    let reply = null;
    if (step.scan) {
      const item = frame.open[open.length];
      const id = opaque(item?.id, ids, 'question id');
      const change = opaque(item?.data?.change, changes, 'change');
      const question = { id, ...address, data: { path: `./exports/${step.scan}.wav`, change } };
      questions.push(question);
      open.push(question);
    } else if (step === 'answers') {
      assert.ok(Array.isArray(frame.reply), where);
      const pending = new Map(history.map(({ send }) => [send.request, send]));
      reply = history.map((entry, j) => {
        entry.request ??= opaque(frame.reply[j]?.request, requests, 'public request');
        return { ...address, request: entry.request, input: entry.input, reply: entry.result };
      });
      // Only the new lookup batch may be permuted; prior attempts stay in order.
      while (pending.size) {
        const key = frame.attempts[attempts.length]?.request;
        assert.ok(pending.has(key), where);
        attempts.push({ ...pending.get(key), method: 'lookup' });
        pending.delete(key);
      }
    } else if (step !== 'restart') {
      const question = questions[step.answer];
      const index = open.indexOf(question);
      if (step.wrong || step.decision === 'bad' || index < 0) {
        const error = frame.reply;
        assert.ok(typeof error?.message === 'string' && error.message.length > 0, where);
        reply = { kind: 'error', message: error.message };
        if (Object.hasOwn(error, 'column')) {
          assert.equal(typeof error.column, 'number', where);
          reply.column = error.column;
        }
      } else {
        const input = { change: question.data.change, decision: step.decision };
        const request = opaque(frame.attempts[attempts.length]?.request, sends, 'native request');
        const send = { method: 'send', child: target, request, input };
        attempts.push(send);
        applied.push({ child: target, input });
        open.splice(index, 1);
        reply = { kind: 'success', value: input };
        history.push({ send, input, result: reply });
      }
    }
    assert.deepEqual(frame, { reply, open, attempts, applied }, where);
  }
}

export async function check(run) {
  for (const [alias, target, path, route, mismatch] of [
    ['desk', 'right', 'a', 'private', 'change'],
    ['queue', 'left', 'b', 'direct', 'id'],
  ]) {
    const job = { alias, target, steps: [
      { scan: path }, { scan: path }, 'restart',
      { answer: 0, decision: 'bad' },
      { answer: 1, decision: 'keep', wrong: route },
      { answer: 0, decision: 'redo', wrong: mismatch },
      { answer: 1, decision: 'keep' },
      { answer: 1, decision: 'keep' },
      { answer: 0, decision: 'redo' },
      'answers', 'restart', { scan: path },
      { answer: 0, decision: 'keep' }, 'answers',
    ] };
    verify(job, await run(structuredClone(job)));
  }
}
