import { test } from 'node:test';
import assert from 'node:assert/strict';
import { read, hint } from '@kalfa/fabsh';

const example = '@mine: saved -> @today.heard { id: id }';
const first = ['mine', 'saved', 'today', 'heard', 'id', 'id'];
const original = { path: 'routes.fab', revision: '1' };
const revised = { ...original, revision: '2' };
const moved = { ...revised, path: 'other.fab' };

function bounds(range, source, handle) {
  assert.deepEqual(range.source, handle);
  assert.ok(Number.isInteger(range.start) && Number.isInteger(range.end));
  assert.ok(0 <= range.start && range.start <= range.end && range.end <= source.length);
}

function span(range, start, end, handle) {
  assert.deepEqual(range.source, handle);
  assert.equal(range.start, start);
  assert.equal(range.end, end);
}

function inspect(source, entry, handle) {
  const result = read(source, entry, { ...handle });
  assert.equal(result.source, source);
  let offset = 0;
  for (const token of result.tokens) {
    span(token.range, offset, offset + token.raw.length, handle);
    assert.equal(token.raw, source.slice(token.range.start, token.range.end));
    offset = token.range.end;
  }
  assert.equal(offset, source.length);
  for (const node of result.nodes) {
    bounds(node.range, source, handle);
    if (node._tag === 'edge') {
      bounds(node.from.range, source, handle);
      bounds(node.to.range, source, handle);
    }
  }
  for (const fault of result.faults) {
    bounds(fault.range, source, handle);
    for (const range of fault.related) bounds(range, source, handle);
  }
  return result;
}

function route([actor, event, target, input, field, value]) {
  return `@${actor}: ${event} -> @${target}.${input} { ${field}: ${value} }`;
}

function checkRoute(node, parts, base, handle) {
  const [actor, event, target, input, field, value] = parts;
  assert.equal(node._tag, 'edge');
  assert.equal(node.to._tag, 'send');
  assert.equal(node.to.map.length, 1);
  const [pair] = node.to.map;
  function name(item, text, start, isActor = false) {
    // The contract names the actor, not how the sigil is represented.
    assert.equal(isActor ? item.text.replace(/^@/, '') : item.text, text);
    const left = isActor && item.range.start === start - 1 ? start - 1 : start;
    span(item.range, left, start + text.length, handle);
  }
  const eventStart = base + `@${actor}: `.length;
  const targetStart = eventStart + `${event} -> @`.length;
  const inputStart = targetStart + `${target}.`.length;
  const fieldStart = inputStart + `${input} { `.length;
  name(node.from.actor, actor, base + 1, true);
  name(node.from.event, event, eventStart);
  name(node.to.actor, target, targetStart, true);
  name(node.to.input, input, inputStart);
  name(pair.field, field, fieldStart);
  name(pair.value, value, fieldStart + `${field}: `.length);
  return eventStart;
}

function checkEvent(source, entry, handle, [actor, event], start) {
  const result = hint(source, entry, start + 2, { ...handle });
  assert.equal(result.expected, 'event');
  assert.equal(result.actor, actor);
  span(result.range, start, start + event.length, handle);
}

test('the example is a complete route in script, prompt and exec', () => {
  for (const entry of ['script', 'prompt', 'exec']) {
    const result = inspect(example, entry, original);
    assert.equal(result.faults.length, 0);
    assert.equal(result.nodes.length, 1);
    const start = checkRoute(result.nodes[0], first, 0, original);
    checkEvent(example, entry, original, first, start);
  }
});

test('routes survive a bad line when only the handle or the script changes', () => {
  const sameEnds = ['mine', 'saved', 'today', 'heard', 'key', 'title'];
  const sameFrom = ['mine', 'saved', 'later', 'noted', 'key', 'title'];
  const sameTo = ['work', 'saved', 'today', 'heard', 'key', 'title'];
  const prefix = `${example}\n@mine:\n`;
  for (const [handle, second] of [
    [original, sameEnds], [revised, sameEnds], [moved, sameEnds],
    [moved, sameFrom], [moved, sameTo], [moved, first], [moved, sameEnds],
    [revised, sameEnds], [original, sameEnds],
  ]) {
    const source = prefix + route(second);
    const result = inspect(source, 'script', handle);
    assert.ok(result.faults.length > 0);
    const edges = result.nodes.filter(node => node._tag === 'edge');
    assert.equal(edges.length, 2);
    const left = checkRoute(edges[0], first, 0, handle);
    const right = checkRoute(edges[1], second, prefix.length, handle);
    checkEvent(source, 'script', handle, first, left);
    checkEvent(source, 'script', handle, second, right);
  }
});

test('the same event at a fixed cursor follows actor, revision and path edits', () => {
  const prefix = `// 🌱 saved\n${example}\n`;
  const start = prefix.length + '@mine: '.length;
  for (const [handle, actor] of [
    [original, 'mine'], [original, 'work'], [revised, 'work'],
    [moved, 'work'], [moved, 'mine'], [moved, 'work'],
  ]) {
    const second = [actor, 'saved', 'today', 'heard', 'key', 'title'];
    const source = prefix + route(second);
    const result = inspect(source, 'script', handle);
    assert.equal(result.faults.length, 0);
    assert.equal(result.nodes.length, 2);
    checkRoute(result.nodes[1], second, prefix.length, handle);
    checkEvent(source, 'script', handle, second, start);
  }
});

test('an unfinished event has matching read and hint diagnostics at EOF', () => {
  const source = '@mine:';
  for (const handle of [original, revised, moved, { path: moved.path }]) {
    const result = inspect(source, 'script', handle);
    const suggestion = hint(source, 'script', source.length, { ...handle });
    const fault = result.faults.find(item => item.expected === 'event');
    assert.ok(fault);
    assert.ok(suggestion.refusal);
    assert.equal(suggestion.refusal.code, fault.code);
    for (const item of [fault, suggestion, suggestion.refusal]) {
      assert.equal(item.expected, 'event');
      assert.equal(item.actor, 'mine');
      span(item.range, source.length, source.length, handle);
    }
  }
});

test('every route prefix and mixed quoted/comment text remain recoverable', () => {
  for (let end = 0; end <= example.length; end++) {
    inspect(example.slice(0, end), 'script', original);
  }
  inspect(`// 🌱 @mine:\nnotes --title "saved -> @today.heard"\n${example}`, 'script', original);
});
