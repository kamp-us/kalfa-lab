import assert from 'node:assert/strict';
import test from 'node:test';
import first from './comment.json' with { type: 'json' };
import { trace } from './recipient.mjs';

const second = { ...first, id: 'second' };
const proposal = comment => ({ comment, patch: 'same patch' });
const finding = comment => ({ comment, verdict: 'verified', evidence: 'same verdict' });
const repair = ['repair', 'propose'];
const verify = ['checks', 'verify'];

function checkProgress(run, statuses, repairs = [], checks = []) {
  assert.deepEqual(run.repairs, repairs);
  assert.deepEqual(run.checks, checks.map(proposal));
  const findings = run.accepted.map(({ input }) => finding(input.comment));
  assert.deepEqual(run.report, statuses && { statuses, findings, flagged: [] });
}

function checkBook(run, book, notebook, accepted = []) {
  assert.equal(run.book, book);
  assert.equal(typeof notebook, 'string');
  assert.equal(run.notebook, notebook);
  assert.deepEqual(run.accepted, accepted);
}

function checkAttempts(runs) {
  const repairs = [];
  for (const run of runs) {
    const sends = [];
    for (const { kind, request, outcome } of run.attempts) {
      assert.ok(kind === 'send' || kind === 'lookup');
      assert.equal(typeof request.id, 'string');
      if (kind === 'send') sends.push([request.target, request.input]);
      if (request.target[0] === 'repair') {
        assert.deepEqual(request.target, repair);
        if (kind === 'send') repairs.push(request);
        assert.deepEqual(request, repairs.find(r => r.id === request.id));
        assert.equal(typeof request.notebook, 'string');
        assert.equal(request.notebook, repairs[0].notebook);
        assert.deepEqual(outcome, { kind: 'success', value: proposal(request.input) });
      } else {
        assert.deepEqual(request.target, verify);
        assert.equal(request.notebook, run.notebook);
        assert.deepEqual(run.accepted, [{ id: request.id, input: request.input }]);
        assert.deepEqual(outcome, { kind: 'success', value: finding(request.input.comment) });
      }
    }
    assert.deepEqual(sends, [
      ...run.repairs.map(input => [repair, input]),
      ...run.checks.map(input => [verify, input]),
    ]);
  }
}

for (const gap of [false, true]) {
  test(`held proposal waits for its original Checks notebook (gap=${gap})`, async () => {
    const runs = await trace(gap);
    assert.equal(runs.length, gap ? 6 : 5);
    const [interrupted, ...rest] = runs;
    const waiting = gap && rest.shift();
    const [fresh, restored, again, back] = rest;
    const A = interrupted.notebook, B = fresh.notebook;
    assert.notEqual(A, B);

    checkBook(interrupted, 'A', A);
    checkProgress(interrupted, null, [first]);
    if (gap) {
      checkBook(waiting, 'B', B);
      checkProgress(waiting, ['pending']);
    }
    const onB = [{ id: fresh.accepted[0]?.id, input: proposal(second) }];
    const onA = [{ id: restored.accepted[0]?.id, input: proposal(first) }];
    checkBook(fresh, 'B', B, onB);
    checkProgress(fresh, ['pending', 'done'], [second], [second]);
    checkBook(restored, 'A', A, onA);
    checkProgress(restored, ['done', 'done'], [], [first]);
    checkBook(again, 'A', A, onA);
    checkProgress(again, ['done', 'done']);
    checkBook(back, 'B', B, onB);
    checkProgress(back, ['done', 'done']);
    checkAttempts(runs);
  });
}

test('notebook, receipt ID and entire input are independently checked', async () => {
  const [interrupted, fresh] = await trace(false);
  const { notebook, accepted } = fresh;
  const [{ id, input }] = accepted;
  checkBook(fresh, 'B', notebook, accepted);
  const rejects = (bookId, receipts) =>
    assert.throws(() => checkBook(fresh, 'B', bookId, receipts), assert.AssertionError);
  rejects(interrupted.notebook, accepted);
  rejects(notebook, [{ id: `${id}-other`, input }]);
  rejects(notebook, [{ id, input: { ...input, extra: true } }]);
});

test('reopened journals return independent proposal and finding snapshots', async () => {
  const [, , fresh, restored, again, back] = await trace(true);
  for (const [before, after] of [[fresh, back], [restored, again]]) {
    assert.notStrictEqual(before.accepted[0].input.comment, after.accepted[0].input.comment);
    assert.notStrictEqual(before.report.findings[0].comment, after.report.findings[0].comment);
  }
});
