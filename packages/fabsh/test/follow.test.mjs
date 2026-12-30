import assert from 'node:assert/strict';
import test from 'node:test';
import { read, hint } from './reader.ts';

const route = '@mine: saved -> @today.heard { id: id }';
const draft = { path: 'draft.fabsh', revision: '7' };

function span(range, start, text) {
  assert.deepEqual([range.start, range.end], [start, start + text.length], text);
}

function ranges(value, source, handle) {
  if (!value || typeof value !== 'object') return;
  // Includes group and related ranges as well as direct .range properties.
  if ('end' in value && 'start' in value) {
    assert.ok(Number.isInteger(value.start) && Number.isInteger(value.end));
    assert.ok(0 <= value.start && value.start <= value.end && value.end <= source.length);
    if (handle) assert.deepEqual(value.source, handle);
    return;
  }
  for (const child of Object.values(value)) ranges(child, source, handle);
}

function checkReading(result, source, handle) {
  assert.equal(result.source, source);
  ranges(result, source, handle);
  let offset = 0;
  for (const token of result.tokens) {
    span(token.range, offset, token.raw);
    offset += token.raw.length;
    assert.equal(token.raw, source.slice(token.range.start, offset));
  }
  assert.equal(offset, source.length);
}

function eventAt(result, actor, start, event) {
  assert.equal(result.expected, 'event');
  assert.equal(result.actor, actor);
  span(result.range, start, event);
}

test('change one route component at a time, including each side of the map', () => {
  const base = { actor: 'mine', event: 'saved', destination: 'today', input: 'heard', field: 'id', value: 'id' };
  for (const edit of [
    {}, { actor: 'archive' }, { event: 'sent' }, { destination: 'log' },
    { input: 'received' }, { field: 'ticket' }, { value: 'ticket' }, { actor: 'saved' },
  ]) {
    const { actor, event, destination, input, field, value } = { ...base, ...edit };
    const prefix = `@${actor}: `;
    const target = `${prefix}${event} -> @${destination}.`;
    const mapping = `${target}${input} { `;
    const source = `${mapping}${field}: ${value} }`;
    for (const entry of ['prompt', 'exec', 'script']) {
      const result = read(source, entry);
      checkReading(result, source);
      assert.deepEqual(result.faults, []);
      for (const lines of [result.nodes, result.normalized]) {
        assert.equal(lines.length, 1);
        const [edge] = lines;
        assert.equal(edge._tag, 'edge');
        assert.equal(edge.to._tag, 'send');
        assert.equal(edge.from.actor.text.replace(/^@/, ''), actor);
        assert.equal(edge.to.actor.text.replace(/^@/, ''), destination);
        assert.equal(edge.from.event.text, event);
        span(edge.from.event.range, prefix.length, event);
        assert.equal(edge.to.input.text, input);
        span(edge.to.input.range, target.length, input);
        assert.equal(edge.to.map.length, 1);
        const [pair] = edge.to.map;
        assert.equal(pair.field.text, field);
        assert.equal(pair.value.text, value);
        span(pair.field.range, mapping.length, field);
        span(pair.value.range, mapping.length + field.length + 2, value);
      }
      eventAt(hint(source, entry, prefix.length + 1), actor, prefix.length, event);
    }
  }
});

test('move a cursor back and forth between identical events after a UTF-16 comment', () => {
  const prefix = `// 🧭 ${route}\n`;
  const second = '@team: saved -> @today.heard { id: id }';
  const source = `${prefix}${route}\n${second}`;
  const result = read(source, 'script', draft);
  checkReading(result, source, draft);
  assert.deepEqual(result.faults, []);
  const starts = [prefix.length + '@mine: '.length, prefix.length + route.length + 1 + '@team: '.length];
  assert.equal(result.nodes.length, 2);
  for (const [index, delta] of [[1, 2], [0, 2], [1, 4], [0, 1], [1, 2]]) {
    const start = starts[index];
    span(result.nodes[index].from.event.range, start, 'saved');
    const resultHint = hint(source, 'script', start + delta, draft);
    ranges(resultHint, source, draft);
    eventAt(resultHint, index === 0 ? 'mine' : 'team', start, 'saved');
  }
});

test('changing only revision, path or handle presence preserves each request’s ranges', () => {
  const retained = [];
  const unlabelled = new Map();
  const missing = '@mine:';
  for (const handle of [
    undefined, draft, { ...draft, revision: '8' }, { path: 'copy.fabsh', revision: '8' },
    { path: 'copy.fabsh' }, undefined, draft,
  ]) {
    for (const source of [missing, route]) {
      const cursor = source === missing ? missing.length : route.indexOf('saved') + 2;
      const result = read(source, 'prompt', handle && { ...handle });
      const suggestion = hint(source, 'prompt', cursor, handle && { ...handle });
      if (!handle) {
        // No prescribed default handle; compare provenance before and after labelled reads.
        const sources = [result.tokens[0].range.source, suggestion.range.source];
        if (unlabelled.has(source)) assert.deepEqual(sources, unlabelled.get(source));
        else unlabelled.set(source, sources);
      }
      function verify() {
        checkReading(result, source, handle);
        ranges(suggestion, source, handle);
        if (source === missing) {
          eventAt(suggestion, 'mine', missing.length, '');
          const fault = result.faults.find(f => f.expected === 'event' && f.actor === 'mine');
          assert.ok(fault);
          span(fault.range, missing.length, '');
          assert.equal(suggestion.refusal.code, fault.code);
          eventAt(suggestion.refusal, 'mine', missing.length, '');
        } else {
          assert.deepEqual(result.faults, []);
          eventAt(suggestion, 'mine', route.indexOf('saved'), 'saved');
        }
      }
      verify();
      retained.push(verify);
    }
  }
  // Earlier results must still describe their own request after later calls.
  for (const verify of retained) verify();
});

test('same-buffer edit and undo, including equal-width replacements and shielded syntax', () => {
  const changed = '@team: moved -> @today.heard { id: id }';
  assert.equal(changed.length, route.length);
  const edits = [route, changed, '@mine:', '# @mine:', '// @mine:', 'from . use la'];
  for (const source of [...edits, ...edits.slice().reverse()]) {
    const isRoute = source === route || source === changed;
    const cursor = isRoute ? 9 : source === 'from . use la' ? source.length - 1 : source.length;
    const suggestion = hint(source, 'prompt', cursor, draft);
    const result = read(source, 'prompt', draft);
    checkReading(result, source, draft);
    ranges(suggestion, source, draft);
    if (source === '@mine:') {
      eventAt(suggestion, 'mine', cursor, '');
      assert.ok(result.faults.some(f => f.actor === 'mine' && f.expected === 'event'));
      continue;
    }
    assert.deepEqual(result.faults, []);
    if (isRoute) {
      const [actor, event] = source === route ? ['mine', 'saved'] : ['team', 'moved'];
      eventAt(suggestion, actor, '@mine: '.length, event);
      assert.equal(result.nodes[0].from.event.text, event);
    } else if (source === 'from . use la') {
      assert.equal(suggestion.room, '.');
      assert.equal(suggestion.refusal, undefined);
      span(suggestion.range, cursor - 1, 'la');
    } else {
      assert.notEqual(suggestion.expected, 'event');
      assert.notEqual(suggestion.refusal?.expected, 'event');
      assert.deepEqual(result.nodes.map(node => node._tag), source.startsWith('#') ? ['post'] : []);
    }
  }
});

test('moving import groups shifts each original name and group independently', () => {
  const short = 'from . use la';
  const long = 'from . use land, try_once';
  for (const groups of [[short, long], [long, short], [short, long]]) {
    const source = groups.join('\n');
    const result = read(source, 'script', draft);
    checkReading(result, source, draft);
    assert.deepEqual(result.faults, []);
    assert.equal(result.normalized.length, 3);
    let offset = 0;
    let index = 0;
    for (const group of groups) {
      if (group === short) {
        const start = offset + short.indexOf('la');
        const suggestion = hint(source, 'script', start + 1, draft);
        ranges(suggestion, source, draft);
        assert.equal(suggestion.room, '.');
        assert.equal(suggestion.refusal, undefined);
        span(suggestion.range, start, 'la');
      }
      for (const name of group === short ? ['la'] : ['land', 'try_once']) {
        const item = result.normalized[index++];
        assert.equal(item._tag, 'import');
        assert.equal(item.room.text, '.');
        assert.equal(item.name.text, name);
        span(item.group, offset, group);
        span(item.name.range, offset + group.indexOf(name), name);
      }
      offset += group.length + 1;
    }
  }
});
