import assert from 'node:assert/strict';

const original = `from . use feedback, repair, checks

feedback as pr
repair as repair
checks as verifier

on @pr#commented (
  $comment -> @repair:propose
           -> @verifier:verify

  on NeedsDecision (
    -> { commentId: $comment.id, reason: .reason }
    -> @pr:flag
  )
)
`;

const renamed = `from . use repair, checks, feedback

checks as gate
feedback as inbox
repair as maker

on @inbox#commented (
  $entry -> @maker:propose
           -> @gate:verify

  on NeedsDecision (
    -> { commentId: $entry.revision, reason: .reason }
    -> @inbox:flag
  )
)
`;

const exchanged = `from . use checks, feedback, repair

repair as verifier
checks as pr
feedback as repair

on @repair#commented (
  $comment -> @verifier:propose
           -> @pr:verify

  on NeedsDecision (
    -> { commentId: $comment.id, reason: .reason }
    -> @repair:flag
  )
)
`;

function event(id, revision, decision, lose = false) {
  return {
    op: 'comment',
    comment: { id, revision, body: `Please review ${id}`, url: `https://example.test/review/${id}` },
    decision,
    ...(lose ? { lose: true } : {}),
  };
}
const ok = (id, rev, patch = 'change A') => event(id, rev, { patch });
const no = (id, rev, reason = 'missing context') => event(id, rev, { reason });
const lost = (id, rev, reason = 'missing context') => event(id, rev, { reason }, true);
const open = () => ({ op: 'reopen' });

async function job(run, source, order, [feedback, repair, checks], field, steps) {
  const observations = await run({ source, steps: structuredClone(steps) });
  assert.ok(Array.isArray(observations));
  assert.equal(observations.length, steps.length);
  assert.equal(new Set(observations).size, steps.length, 'fresh snapshots');

  const starts = [...order], calls = [], verified = [], flags = [], statuses = [];
  const ids = new Set();
  let outstanding;
  for (const [index, step] of steps.entries()) {
    const snapshot = observations[index];
    const prefix = `${order.join('/')} ${field} step ${index + 1}`;
    assert.ok(Array.isArray(snapshot.calls), prefix);
    function send(alias, operation, input) {
      const id = snapshot.calls[calls.length]?.id;
      assert.ok(typeof id === 'string' && id.length > 0 && !ids.has(id), `${prefix}: fresh ${operation} ID`);
      ids.add(id);
      const request = { method: 'send', alias, operation, id, input };
      calls.push(request);
      return request;
    }
    if (step.op === 'reopen') {
      starts.push(...order);
      if (outstanding) {
        calls.push({ ...outstanding, method: 'lookup' });
        statuses[statuses.length - 1] = 'done';
        outstanding = undefined;
      }
    } else {
      const { comment, decision } = step;
      send(repair, 'propose', comment);
      if ('patch' in decision) {
        const input = { comment, patch: decision.patch };
        send(checks, 'verify', input);
        verified.push(input);
      } else {
        const input = { commentId: comment[field], reason: decision.reason };
        const receipt = send(feedback, 'flag', input);
        flags.push(input);
        if (step.lose) outstanding = receipt;
      }
      statuses.push(step.lose ? 'pending' : 'done');
    }
    assert.deepEqual(snapshot.starts, starts, `${prefix}: starts`);
    assert.deepEqual(snapshot.calls.map(({ method, alias, operation, id, input }) =>
      ({ method, alias, operation, id, input })), calls, `${prefix}: calls`);
    assert.deepEqual(snapshot.verified, verified, `${prefix}: verified`);
    assert.deepEqual(snapshot.flags, flags, `${prefix}: flags`);
    assert.deepEqual(snapshot.statuses, statuses, `${prefix}: statuses`);
  }
}

export async function check(run) {
  const usual = ['pr', 'repair', 'verifier'];
  await job(run, original, usual, usual, 'id', [
    ok('a', 'r1'), no('b', 'r1'), lost('c', 'r2', 'owner needed'), open(), open(), ok('d', 'r3'),
  ]);
  await job(run, renamed, ['gate', 'inbox', 'maker'], ['inbox', 'maker', 'gate'], 'revision', [
    ok('e', 'r4'), lost('f', 'r5'), open(), lost('g', 'r5'), open(), open(),
  ]);
  await job(run, exchanged, ['verifier', 'pr', 'repair'], ['repair', 'verifier', 'pr'], 'id', [
    lost('h', 'r6'), open(), ok('i', 'r7'), ok('j', 'r7', 'change B'), no('k', 'r8'), open(),
  ]);
  await job(run, original.replace('$comment.id', '$comment.revision'), usual, usual, 'revision', [
    no('m', 'r9'), ok('n', 'r10'), no('p', 'r11', 'ambiguous'), lost('q', 'r12'), open(), open(),
  ]);
}
