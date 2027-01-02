import assert from 'node:assert/strict';

export async function check(run) {
  const a = { repository: 'orchard/red-2', intent: 'keep records', scope: 'trees/fruit.js' };
  const b = { scope: 'water/flow.js', repository: 'valley/blue-7', intent: 'reduce noise' };
  const nextA = { revision: 'r-14', body: 'Check the branch' };
  const nextB = { revision: 'b.72', body: 'Review flow rate' };
  const steps = [
    { room: 'a', args: a, comment: { revision: 'r-13', body: 'Missing seeds' } },
    { room: 'b', args: b, comment: { revision: 'b.71', body: 'Unexpected overflow' } },
    { room: 'a', args: { ...a, scope: b.scope }, comment: { revision: 'r-99', body: 'Wrong branch' } },
    { room: 'b', args: { ...b, scope: a.scope }, comment: { revision: 'b.90', body: 'Wrong stream' } },
    { room: 'a', args: { intent: a.intent, scope: a.scope, repository: a.repository }, comment: nextA },
    { room: 'b', args: { repository: b.repository, intent: b.intent, scope: b.scope }, comment: nextB },
    { room: 'a', args: { ...a, repository: b.repository }, comment: nextB },
    { room: 'b', args: { ...b, intent: a.intent }, comment: nextA },
    { room: 'a', args: a },
    { room: 'b', args: b, comment: nextB },
    { room: 'a', args: { ...a, intent: b.intent } },
    { room: 'b', args: { ...b, repository: a.repository } },
    { room: 'a', args: a, comment: nextA },
    { room: 'b', args: b },
    { room: 'a', args: a, comment: { revision: 'r-14', body: 'New leaf' } },
    { room: 'b', args: b, comment: { revision: 'b.73', body: 'Review flow rate' } },
  ];

  const frames = await run(structuredClone(steps));
  assert.ok(Array.isArray(frames));
  assert.equal(frames.length, steps.length);
  const notebooks = new Set();
  const rooms = new Map();
  for (const [i, { room, args, comment }] of steps.entries()) {
    const frame = frames[i];
    const label = `step ${i + 1} room ${room}`;
    if (!rooms.has(room)) {
      const children = {};
      for (const name of ['pr', 'repair', 'verifier']) {
        const id = frame.children[name].notebook;
        assert.equal(typeof id, 'string', label);
        assert.ok(id.length > 0 && !notebooks.has(id), `${label} ${name} notebook`);
        notebooks.add(id);
        children[name] = { notebook: id, args: { repository: args.repository } };
      }
      rooms.set(room, { original: args, children, reviews: [] });
    }
    const { original, children, reviews } = rooms.get(room);
    const accepted = Object.keys(original).every(key => args[key] === original[key]);
    if (accepted && comment) {
      reviews.push({ revision: comment.revision, problem: comment.body, intent: original.intent, scope: original.scope });
    }
    assert.deepStrictEqual(frame, { accepted, children, reviews }, label);
  }
}
