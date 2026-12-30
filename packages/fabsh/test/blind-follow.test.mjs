import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, hint } from '@kalfa/fabsh';

const handle = { path: 'desk.fab', revision: 'v1' };
const fixed = '@mine: saved -> @today.heard { key: tag }';

function at(range, start, word, request) {
  assert.deepEqual(range.source, request);
  assert.equal(range.start, start);
  assert.equal(range.end, start + word.length);
}

test('editing one name on the left moves or preserves the untouched right route', () => {
  const left = ['mine', 'saved', 'today', 'heard', 'key', 'tag'];
  for (const [index, replacement] of [
    [5, 'ref'], [4, 'uid'], [5, 'tag'], [3, 'noted'], [2, 'later'],
    [1, 'filed'], [0, 'work'], [1, 'published'], [1, 'filed'],
  ]) {
    left[index] = replacement;
    const [actor, event, target, input, field, value] = left;
    const prefix = `@${actor}: ${event} -> @${target}.${input} { ${field}: ${value} }\n@mine:\n`;
    const reading = read(prefix + fixed, 'script', handle);
    const edges = reading.nodes.filter(line => line._tag === 'edge');
    assert.equal(edges.length, 2);
    for (const [edge, words, base] of [
      [edges[0], left, 0],
      [edges[1], ['mine', 'saved', 'today', 'heard', 'key', 'tag'], prefix.length],
    ]) {
      const { from, to } = edge;
      const pair = to.map[0];
      const items = [from.actor, from.event, to.actor, to.input, pair.field, pair.value];
      assert.deepEqual(items.map(item => item.text.replace(/^@/, '')), words);
      const eventStart = base + words[0].length + 3;
      const inputStart = eventStart + words[1].length + ' -> @'.length + words[2].length + 1;
      const fieldStart = inputStart + words[3].length + ' { '.length;
      at(from.event.range, eventStart, words[1], handle);
      at(to.input.range, inputStart, words[3], handle);
      at(pair.field.range, fieldStart, words[4], handle);
      at(pair.value.range, fieldStart + words[4].length + 2, words[5], handle);
    }
  }
});

test('hint alone tracks a changing event end at a fixed cursor and then a moved occurrence', () => {
  const firstStart = '@mine: '.length;
  for (const event of ['sent', 'submitted', 'saved', 'sent']) {
    const first = `@mine: ${event} -> @today.heard { key: tag }`;
    const source = `${first}\n${fixed}`;
    const secondStart = first.length + 1 + firstStart;
    for (const [start, name] of [[firstStart, event], [secondStart, 'saved'], [firstStart, event]]) {
      const result = hint(source, 'script', start + 1, handle);
      assert.equal(result.expected, 'event');
      assert.equal(result.actor, 'mine');
      at(result.range, start, name, handle);
    }
  }
});

test('each API observes the current fields of a reused request object', () => {
  const source = `@work: saved -> @today.heard { key: tag }\n${fixed}`;
  const start = source.lastIndexOf('saved');
  for (const getRange of [
    request => hint(source, 'script', start + 1, request).range,
    request => read(source, 'script', request).nodes[1].from.event.range,
  ]) {
    const request = { ...handle };
    for (const [path, revision] of [
      ['desk.fab', 'v1'], ['desk.fab', 'v2'], ['copy.fab', 'v2'],
      ['copy.fab', undefined], ['copy.fab', 'v1'], ['desk.fab', 'v1'],
    ]) {
      request.path = path;
      if (revision === undefined) delete request.revision;
      else request.revision = revision;
      const expected = { ...request };
      at(getRange(request), start, 'saved', expected);
    }
  }
});
