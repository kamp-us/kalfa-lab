import assert from 'node:assert/strict';

function ci(lines, omitted) {
  const evidence = lines.slice(-5);
  const sha = (i, label) => {
    const match = evidence[i]?.match(/^push ([AB]) ([0-9a-f]{10});/);
    assert.equal(match?.[1], label);
    return `${label} ${match[2]}`;
  };
  const a = sha(0, 'A');
  const b = sha(1, 'B');
  assert.notEqual(a.slice(2), b.slice(2));
  const failure = '(check B failed: expected 375 cents, got 128)';
  const current = `${b} ${omitted ? 'pending' : 'failed'}`;
  assert.deepEqual(evidence, [
    `push ${a}; tested ${a} | current: ${a} pending`,
    `push ${b}; tested ${b} | current: ${b} pending`,
    `finish A; report: ${omitted ? 'none' : `${a} passed (check A passed)`} | current: ${b} pending`,
    `finish B; report: ${omitted ? 'none' : `${b} failed ${failure}`} | current: ${current}`,
    `reopen PR from disk | current: ${current}${omitted ? '' : ` ${failure}`}`,
  ]);
}

function events(lines, names) {
  const result = [];
  for (const line of lines) {
    const text = line.trimStart();
    const name = names.find(n => text.startsWith(n + ' '));
    if (name) result.push([name, JSON.parse(text.slice(name.length))]);
  }
  return result;
}

function overnight(lines, revised) {
  const calls = events(lines, ['@verifier:verify', '@pr:flag']);
  assert.ok(calls.some(([name, data]) => name === '@verifier:verify' && data.comment?.id === '41'));
  assert.deepEqual(calls.filter(([name]) => name === '@pr:flag'), [
    ['@pr:flag', { commentId: revised ? 'rev-42' : '42', reason: 'Missing context' }],
  ]);
}

function remind(lines, explicit) {
  const caller = explicit ? '@can' : '@mine';
  assert.deepEqual(lines.map(s => s.trimStart()).filter(s => s.startsWith('@book =')), [`@book = ${caller}`]);
  const path = './exports/mix.wav';
  const notes = explicit
    ? [{ id: 7, text: `${path}: check the bass` }]
    : [{ id: 7, text: `${path}: lower the kick` }, { id: 8, text: `${path}: soften the snare` }];
  const ids = notes.map(note => note.id);
  assert.deepEqual(events(lines, ['@report:review', '#reported']), ['A', 'B'].flatMap(change => [
    ['@report:review', { path, change, notes }],
    ['#reported', { path, change, ids }],
  ]));
}

export async function check(run) {
  const requests = [
    { room: 'ci' },
    { room: 'overnight' },
    { room: 'remind' },
    { room: 'ci', name: 'remind', cwd: 'overnight' },
    { room: 'overnight', name: 'ci', cwd: 'remind' },
    { room: 'remind', name: 'overnight', cwd: 'ci' },
    { room: 'ci', name: 'checks', cwd: 'remind', edit: 'omit-report' },
    { room: 'overnight', name: 'review', cwd: 'ci', edit: 'revision' },
    { room: 'remind', start: 'remind with { book: @can } as today' },
    { room: 'remind', name: 'mix', cwd: 'overnight', start: 'mix with { book: @can } as today' },
    { room: 'ci', edit: 'missing' },
    { room: 'ci', name: 'pipeline', cwd: 'overnight', edit: 'moved' },
  ];
  for (const request of requests) {
    const { status, stdout, stderr } = await run(request);
    const { room, name = room, edit, start } = request;
    try {
      if (edit === 'missing' || edit === 'moved') {
        assert.notEqual(status, 0);
        assert.equal(stdout, '');
        const location = edit === 'missing' ? '9:6' : '10:5';
        const suffix = `${name}.fab:${location}: Missing operation @repo:missing\nAvailable calls: @repo:report\n`;
        assert.ok(stderr.endsWith(suffix), stderr);
        continue;
      }
      assert.equal(status, 0, stderr);
      assert.equal(stderr, '');
      const lines = stdout.replace(/\n$/, '').split('\n');
      if (room === 'ci') ci(lines, edit === 'omit-report');
      if (room === 'overnight') overnight(lines, edit === 'revision');
      if (room === 'remind') remind(lines, Boolean(start));
    } catch (error) {
      throw new Error(`${JSON.stringify(request)}: ${error.message}`, { cause: error });
    }
  }
}
