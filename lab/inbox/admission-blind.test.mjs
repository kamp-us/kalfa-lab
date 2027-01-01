import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cwd = fileURLToPath(new URL('.', import.meta.url));
const slot = 'A';
const request = (id, input) => ({ sender: 'one', id, input });
const note = (id, number, text) => request(id, { note: { number, text } });
const lines = source => source.trimEnd().split('\n').map(line => JSON.parse(line));

function history(name, steps) {
  test(name, t => {
    const root = mkdtempSync(join(cwd, '.admission-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));

    function run(phase, batch) {
      const child = spawnSync(process.execPath, ['receiver.mjs', root, slot, phase], {
        cwd, encoding: 'utf8', input: JSON.stringify(batch), timeout: 10000, killSignal: 'SIGKILL',
      });
      assert.ifError(child.error);
      assert.equal(child.status, phase === 'hold' ? 73 : 0, `${phase}: ${child.stderr}`);
      return lines(child.stdout);
    }

    const init = run('init');
    const { recipient } = init[0];
    assert.ok(typeof recipient === 'string' && recipient.length > 0);
    assert.deepEqual(init, [{ recipient, saved: [] }]);
    const addressed = steps.map(([valid, req]) => [valid, { ...req, recipient }]);
    const accepted = [];
    const replies = addressed.map(([valid, req]) => {
      if (!valid) return { id: req.id, result: 'invalid' };
      accepted.push(req);
      return accepted.length === 1 ? { accepted: req.id } : { id: req.id, result: 'accepted' };
    });
    assert.deepEqual(run('hold', addressed.map(([, req]) => req)), replies);

    const files = readdirSync(root).filter(file => /^inbox-.*\.json$/.test(file));
    assert.equal(files.length, 1);
    assert.deepEqual(JSON.parse(readFileSync(join(root, files[0]), 'utf8')),
      accepted.map(request => ({ request, finished: false })));
    const dispatches = () => lines(readFileSync(join(root, 'dispatches'), 'utf8'));
    const held = ['hold', accepted[0]];
    assert.deepEqual(dispatches(), [held]);

    const saved = { recipient, saved: accepted.map(req => req.input.note) };
    const answers = accepted.map(req => ({ id: req.id, answer: req.input.note.number }));
    const log = [held, ...accepted.map(req => ['recover', req])];
    assert.deepEqual(run('recover'), [...answers, saved]);
    assert.deepEqual(dispatches(), log);
    assert.deepEqual(run('recover'), [saved]);
    assert.deepEqual(dispatches(), log);
  });
}

history('missing text cannot take the first handler slot or reserve the corrected ID', [
  [false, request('fix', { note: { number: 7 } })],
  [true, note('fix', 7, '')],
  [true, note('next', 0, 'second')],
]);

history('queued numeric strings and fractions are refused without coercion or persistence', [
  [true, note('first', -2, 'held')],
  [false, note('retry', '12', 'same text')],
  [false, note('fraction', 1.5, 'not an integer')],
  [true, note('middle', 3, 'between')],
  [true, note('retry', 12, 'same text')],
]);

history('bad note shapes and non-string text leave the queue open for correction', [
  [false, request('absent', {})],
  [false, request('null', { note: null })],
  [true, note('start', 1, 'first')],
  [false, request('missing', { note: { text: 'no number' } })],
  [false, note('repair', 4, false)],
  [false, request('repair', { note: { number: 4 } })],
  [true, note('repair', 4, '  kept\nverbatim  ')],
]);
