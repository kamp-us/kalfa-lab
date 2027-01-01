import assert from 'node:assert/strict';

const jobs = [
  ['native', '21'],
  ['script', '12'],
  ['lost', '21'],
  ['alias', '12'],
  ['swapped', '21'],
  ['missing', '12', 'Unhandled NeedsDecision from @repair:propose'],
  ['wrong', '21', 'Call must declare tagged error Other'],
  ['typo', '12', 'Missing operation @tool:missing'],
];

function comment(number) {
  const id = `4${number}`;
  return { id, url: `local/${id}`, revision: `rev-${id}`, body: 'Check this edit' };
}

function expectedFrames(mode, order, observed) {
  const recover = mode === 'lost' || mode === 'alias';
  const swapped = mode === 'swapped';
  const comments = Array.from(order, comment);
  const roles = mode === 'native' ? ['outer'] : ['outer', 'inner'];
  const aliases = { outer: 'repair', inner: mode === 'alias' ? 'other' : 'tool' };
  const notebooks = new Map();
  const ids = new Set();
  const frames = [];
  const state = { outer: [], inner: [], executed: [], answers: [], verified: [], flags: [] };
  const snapshot = () => frames.push(structuredClone(state));

  function send(input, index) {
    for (const role of roles) {
      // Bind opaque values only at the first frame containing this send.
      const { id, notebook } = observed[recover ? 0 : index][role][index];
      assert.ok(typeof id === 'string' && id.length > 0 && !ids.has(id));
      ids.add(id);
      if (!notebooks.has(role)) {
        assert.ok(typeof notebook === 'string' && notebook.length > 0);
        assert.ok(!Array.from(notebooks.values()).includes(notebook));
        notebooks.set(role, notebook);
      }
      state[role].push({ method: 'send', id, notebook: notebooks.get(role), alias: aliases[role], input });
    }
    state.executed.push(input);
  }

  function deliver(comment) {
    const { id } = comment;
    if (id === (swapped ? '41' : '42')) {
      const reason = swapped ? 'Pick a target' : 'Missing context';
      state.answers.push({ id, kind: 'failure', tag: 'NeedsDecision', instance: true, reason });
      state.flags.push({ commentId: id, reason });
    } else {
      const value = { comment, patch: 'sample patch' };
      state.answers.push({ id, kind: 'success', value });
      state.verified.push(value);
    }
    snapshot();
  }

  if (recover) {
    comments.forEach(send);
    snapshot();
    for (let i = comments.length - 1; i >= 0; i--) {
      for (const role of roles) state[role].push({ ...state[role][i], method: 'lookup' });
      deliver(comments[i]);
    }
    snapshot();
  } else {
    comments.forEach((input, index) => {
      send(input, index);
      deliver(input);
    });
  }
  return frames;
}

export async function check(run) {
  const failures = [];
  for (const [mode, order, error = null] of jobs) {
    const rows = await run([{ mode, order }]);
    try {
      const frames = error ? [] : expectedFrames(mode, order, rows[0].frames);
      assert.deepStrictEqual(rows, [{ declared: error ? null : true, error, frames }]);
    } catch (cause) {
      failures.push(new Error(`${mode}/${order}: ${cause.message}`, { cause }));
    }
  }
  if (failures.length) throw new AggregateError(failures, failures.map(e => e.message).join('\n'));
}
