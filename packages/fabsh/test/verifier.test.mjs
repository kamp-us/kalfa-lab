import assert from 'node:assert/strict';
import test from 'node:test';
import { read, hint } from './reader.ts';

const entries = ['prompt', 'exec', 'script'];
const handle = { path: 'draft.fabsh', revision: 'r7' };
const route = '@mine: saved -> @today.heard { id: id }';

function bounds(source, range) {
  assert.ok(Number.isInteger(range.start) && Number.isInteger(range.end));
  assert.ok(0 <= range.start && range.start <= range.end && range.end <= source.length,
    `outside ${JSON.stringify(source)}: [${range.start}, ${range.end})`);
  assert.deepEqual(range.source, handle);
}

function at(range, start, text) {
  assert.deepEqual([range.start, range.end], [start, start + text.length], text);
  assert.deepEqual(range.source, handle);
}

function diagnostic(source, fault) {
  bounds(source, fault.range);
  for (const related of fault.related) bounds(source, related);
}

function reading(source, entry) {
  const result = read(source, entry, handle);
  assert.equal(result.source, source);
  let offset = 0;
  for (const token of result.tokens) {
    bounds(source, token.range);
    assert.equal(token.range.start, offset, `${entry}: ${JSON.stringify(source)}`);
    offset = token.range.end;
    assert.equal(token.raw, source.slice(token.range.start, offset));
  }
  assert.equal(offset, source.length);
  for (const fault of result.faults) diagnostic(source, fault);
  return result;
}

function completion(source, entry, cursor) {
  const result = hint(source, entry, cursor, handle);
  bounds(source, result.range);
  if (result.refusal) diagnostic(source, result.refusal);
  return result;
}

function shared(source) {
  const results = entries.map(entry => reading(source, entry));
  for (const result of results) {
    assert.deepEqual(result.faults, []);
    assert.deepEqual(result.nodes, results[0].nodes);
    assert.deepEqual(result.normalized, results[0].normalized);
  }
  assert.equal(results[0].nodes.length, 1);
  return results[0];
}

test('tokens cover every UTF-16 prefix, including incomplete syntax and quoted punctuation', () => {
  for (const entry of entries) {
    for (let end = 0; end <= route.length; end++) reading(route.slice(0, end), entry);
  }
  const script = `// 🧭 @mine:\nnotes --title "a, b: # // -> { id: id }" as mine\n${route}`;
  for (let end = 0; end <= script.length; end++) reading(script.slice(0, end), 'script');
});

test('a shared route locates both endpoints and distinguishes the two mapped ids', () => {
  const [edge] = shared(route).nodes;
  assert.equal(edge._tag, 'edge');
  at(edge.range, 0, route);
  assert.equal(edge.to._tag, 'send');
  bounds(route, edge.from.range);
  bounds(route, edge.to.range);
  assert.ok(edge.from.range.end <= edge.to.range.start);
  assert.ok(edge.from.range.start <= edge.from.actor.range.start && edge.from.range.end >= edge.from.event.range.end);
  assert.ok(edge.to.range.start <= edge.to.actor.range.start && edge.to.range.end >= edge.to.input.range.end);
  for (const [actor, name] of [[edge.from.actor, 'mine'], [edge.to.actor, 'today']]) {
    // The contract does not specify whether the actor span includes its sigil.
    assert.equal(actor.text.replace(/^@/, ''), name);
    const start = route.indexOf(`@${name}`);
    if (actor.range.start === start) at(actor.range, start, `@${name}`);
    else at(actor.range, start + 1, name);
  }
  assert.equal(edge.from.event.text, 'saved');
  at(edge.from.event.range, route.indexOf('saved'), 'saved');
  assert.equal(edge.to.input.text, 'heard');
  at(edge.to.input.range, route.indexOf('heard'), 'heard');
  assert.equal(edge.to.map.length, 1);
  const [{ field, value }] = edge.to.map;
  assert.equal(field.text, 'id');
  assert.equal(value.text, 'id');
  at(field.range, route.indexOf('id'), 'id');
  at(value.range, route.lastIndexOf('id'), 'id');
});

test('an unfinished source expects its own event at the cursor in read and hint', () => {
  const source = '@mine:';
  for (const entry of entries) {
    const { faults } = reading(source, entry);
    const result = completion(source, entry, source.length);
    assert.equal(result.expected, 'event');
    assert.equal(result.actor, 'mine');
    at(result.range, source.length, '');
    const fault = faults.find(item => item.expected === 'event' && item.actor === 'mine');
    assert.ok(fault, entry);
    at(fault.range, source.length, '');
    assert.equal(result.refusal.code, fault.code);
    assert.equal(result.refusal.expected, fault.expected);
    assert.equal(result.refusal.actor, fault.actor);
    assert.deepEqual(result.refusal.range, fault.range);
  }
});

test('an interior event cursor selects the whole event, not a repeated spelling', () => {
  for (const [source, actor] of [[route, 'mine'], ['@savedbox: saved -> @today.saved { id: id }', 'savedbox']]) {
    const start = source.indexOf(': ') + 2;
    for (const entry of entries) {
      assert.deepEqual(reading(source, entry).faults, []);
      for (let cursor = start + 1; cursor < start + 'saved'.length; cursor++) {
        const result = completion(source, entry, cursor);
        assert.equal(result.expected, 'event');
        assert.equal(result.actor, actor);
        at(result.range, start, 'saved');
      }
    }
  }
});

test('a grammatical import still hints the local name inside la', () => {
  const source = 'from . use la';
  assert.equal(shared(source).nodes[0]._tag, 'imports');
  for (const entry of entries) {
    const result = completion(source, entry, source.indexOf('la') + 1);
    assert.equal(result.refusal, undefined);
    assert.equal(result.room, '.');
    // No import expectation literal is specified. Check context and replacement span instead.
    assert.equal(typeof result.expected, 'string');
    assert.ok(result.expected.trim());
    assert.notEqual(result.expected, 'event');
    at(result.range, source.indexOf('la'), 'la');
  }
});

test('grouped imports keep the original group and each distinct name in source order', () => {
  const source = 'from . use land, try_once';
  const { nodes: [group], normalized } = shared(source);
  assert.equal(group._tag, 'imports');
  assert.equal(group.room.text, '.');
  at(group.range, 0, source);
  const names = ['land', 'try_once'];
  assert.deepEqual(group.names.map(name => name.text), names);
  assert.equal(normalized.length, names.length);
  for (const [index, name] of names.entries()) {
    const item = normalized[index];
    assert.equal(item._tag, 'import');
    assert.equal(item.room.text, '.');
    assert.equal(item.name.text, name);
    assert.deepEqual(item.group, group.range);
    at(group.names[index].range, source.indexOf(name), name);
    at(item.name.range, source.indexOf(name), name);
  }
});

test('prompt posts and whole-line comments shield apparent event syntax', () => {
  for (const source of ['# @mine:', '// @mine:']) {
    const result = reading(source, 'prompt');
    assert.deepEqual(result.faults, []);
    if (source.startsWith('#')) {
      assert.deepEqual(result.nodes.map(node => node._tag), ['post']);
    } else {
      assert.deepEqual(result.nodes, []);
      assert.ok(result.tokens.some(token => token.kind === 'comment'));
    }
    const cursor = completion(source, 'prompt', source.length);
    assert.notEqual(cursor.expected, 'event');
    assert.notEqual(cursor.refusal?.expected, 'event');
  }
});

test('a nested ticket belongs to land, nightly to schedule; quotes preserve literal text', () => {
  const inner = '(land --ticket 7)';
  for (const quoted of [false, true]) {
    const source = `schedule --step ${quoted ? `"${inner}"` : inner} as nightly`;
    const [outer] = shared(source).nodes;
    assert.equal(outer._tag, 'start');
    assert.equal(outer.program.text, 'schedule');
    assert.equal(outer.alias.text, 'nightly');
    assert.equal(outer.args.length, 1);
    const [step] = outer.args;
    assert.equal(step.name.text.replace(/^--/, ''), 'step');
    if (quoted) {
      assert.equal(step.value._tag, 'quoted');
      assert.equal(step.value.text, inner);
    } else {
      assert.equal(step.value._tag, 'step');
      const land = step.value.start;
      assert.equal(land.program.text, 'land');
      assert.equal(land.args.length, 1);
      const [ticket] = land.args;
      assert.equal(ticket.name.text.replace(/^--/, ''), 'ticket');
      assert.equal(ticket.value.text, '7');
    }
  }
});

test('script recovery retains both starts around a faulty line', () => {
  const source = 'notes as mine\n@mine:\nbrief as report';
  const { nodes, faults } = reading(source, 'script');
  assert.ok(faults.length > 0);
  const starts = nodes.filter(node => node._tag === 'start');
  assert.deepEqual(starts.map(node => [node.program.text, node.alias.text]), [
    ['notes', 'mine'], ['brief', 'report'],
  ]);
  at(starts[0].program.range, 0, 'notes');
  at(starts[1].program.range, source.indexOf('brief'), 'brief');
});
