import assert from 'node:assert/strict';

const success = { kind: 'success', value: true };

function remember(ids, id) {
  assert.equal(typeof id, 'string');
  assert.ok(id.length > 0 && !ids.has(id), 'expected a new nonempty opaque ID');
  ids.add(id);
  return id;
}

function refusal(reply) {
  assert.match(reply.message, /ended/i);
  const expected = { kind: 'error', message: reply.message };
  if (Object.hasOwn(reply, 'column')) {
    assert.equal(typeof reply.column, 'number');
    expected.column = reply.column;
  }
  return expected;
}

async function verify(run, job) {
  const frames = await run(structuredClone(job));
  assert.ok(Array.isArray(frames));
  assert.equal(frames.length, job.steps.length);
  const attempts = [], events = [], records = [], answers = [];
  const callers = new Set(), eventIds = new Set(), sends = new Map();

  for (const [i, step] of job.steps.entries()) {
    const frame = frames[i];
    let reply;
    if (step === 'restart') {
      reply = null;
    } else if (step === 'answers') {
      // Match this batch by inner identity, including for identical comments.
      const pending = new Map(sends);
      while (pending.size) {
        const request = frame.attempts[attempts.length]?.request;
        assert.ok(pending.has(request), 'missing, repeated or unknown lookup');
        attempts.push({ method: 'lookup', request, input: pending.get(request) });
        pending.delete(request);
      }
      for (const [index, answer] of answers.entries()) {
        if (!Object.hasOwn(answer, 'request')) {
          answer.request = remember(callers, frame.reply[index]?.request);
        }
      }
      reply = answers;
    } else if (job.final && sends.size) {
      reply = refusal(frame.reply);
    } else {
      const { id, revision } = step;
      const input = { id, revision, body: `Fix ${id}`, url: `local/${id}` };
      const request = frame.attempts[attempts.length]?.request;
      assert.equal(typeof request, 'string');
      assert.ok(request.length > 0 && !sends.has(request), 'invalid or reused send ID');
      sends.set(request, input);
      attempts.push({ method: 'send', request, input });
      answers.push({ actor: job.alias, operation: 'submit', input, reply: success });
      events.push({
        id: remember(eventIds, frame.events[events.length]?.id),
        data: { commentId: id, evidence: 'sample check' },
      });
      records.push({ commentId: id, reason: 'sample check' });
      reply = success;
    }
    assert.deepEqual(frame, { reply, attempts, events, records }, `${job.alias}/${job.child}/${job.event} final=${job.final} step ${i + 1}`);
  }
}

export async function check(run) {
  const a = { id: '57', revision: 'b9c' };
  const b = { id: '82', revision: 'fa4' };
  const c = { id: '109', revision: 'd0a' };
  const R = 'restart', H = 'answers';
  const jobs = [
    { alias: 'desk', child: 'night', event: 'reviewed', final: true,
      steps: [a, a, b, H, R, H, c, a, R, H] },
    { alias: 'queue', child: 'day', event: 'finished', final: true,
      steps: [b, H, R, b, c, H, R, a, H] },
    { alias: 'desk', child: 'night', event: 'finished', final: false,
      steps: [c, a, c, H, R, H, b, c, R, H] },
    { alias: 'queue', child: 'day', event: 'reviewed', final: false,
      steps: [a, H, R, b, a, H, c, R, a, H] },
  ];
  for (const job of jobs) await verify(run, job);
}
