import assert from "node:assert/strict";
import test from "node:test";
import { hint, read } from "@kalfa/fabsh";

const example = "@mine: saved -> @today.heard { id: id }";
const original = { path: "notes.fabsh", revision: "1" };
const revised = { path: "notes.fabsh", revision: "2" };
const moved = { path: "other.fabsh", revision: "2" };

function checkRange(range, handle, start, end) {
  assert.deepEqual(range.source, handle);
  assert.equal(range.start, start);
  assert.equal(range.end, end);
}

function readScript(source, handle) {
  const result = read(source, "script", handle);
  assert.equal(result.source, source);
  let offset = 0;
  for (const token of result.tokens) {
    const end = offset + token.raw.length;
    checkRange(token.range, handle, offset, end);
    assert.equal(token.raw, source.slice(offset, end));
    offset = end;
  }
  assert.equal(offset, source.length);
  for (const fault of result.faults) {
    for (const { source: origin, start, end } of [fault.range, ...fault.related]) {
      assert.deepEqual(origin, handle);
      assert.ok(Number.isInteger(start) && Number.isInteger(end));
      assert.ok(0 <= start && start <= end && end <= source.length);
    }
  }
  return result;
}

const first = { actor: "mine", event: "saved", target: "today", input: "heard", field: "id", value: "id" };
const second = { ...first, value: "pk" };

function route({ actor, event, target, input, field, value }) {
  return `@${actor}: ${event} -> @${target}.${input} { ${field}: ${value} }`;
}

function checkRoute(node, expected, offset, handle) {
  assert.equal(node._tag, "edge");
  assert.equal(node.to._tag, "send");
  const { actor, event, target, input, field, value } = expected;
  const eventAt = offset + `@${actor}: `.length;
  const targetAt = eventAt + `${event} -> @`.length;
  const inputAt = targetAt + `${target}.`.length;
  const fieldAt = inputAt + `${input} { `.length;
  function name(part, text, start, isActor = false) {
    assert.equal(part.text, text);
    // The actor location may include its @ sigil.
    const left = isActor && part.range.start === start - 1 ? start - 1 : start;
    checkRange(part.range, handle, left, start + text.length);
  }
  name(node.from.actor, actor, offset + 1, true);
  name(node.from.event, event, eventAt);
  name(node.to.actor, target, targetAt, true);
  name(node.to.input, input, inputAt);
  assert.equal(node.to.map.length, 1);
  name(node.to.map[0].field, field, fieldAt);
  name(node.to.map[0].value, value, fieldAt + `${field}: `.length);
}

function checkEvent(source, start, { actor, event }, handle) {
  const result = hint(source, "script", start + 2, handle);
  assert.equal(result.expected, "event");
  assert.equal(result.actor, actor);
  checkRange(result.range, handle, start, start + event.length);
}

test("a script retains every prefix and reads the complete mapped route", () => {
  for (let end = 0; end < example.length; end++) readScript(example.slice(0, end), original);
  const result = readScript(example, original);
  assert.equal(result.faults.length, 0);
  assert.equal(result.nodes.length, 1);
  checkRoute(result.nodes[0], first, 0, original);
  checkEvent(example, example.indexOf("saved"), first, original);
});

test("recovery keeps both routes and hints track each occurrence across edits", () => {
  const prefix = "// 📝\n";
  for (const [right, handle] of [
    [second, original],
    [second, revised],
    [second, moved],
    [{ ...second, actor: "ours" }, moved],
    [{ ...second, event: "moved" }, moved],
    [{ ...second, target: "other", input: "noted" }, moved],
    [{ ...second, field: "to" }, moved],
    [second, moved],
  ]) {
    const before = `${prefix}${route(first)}\n@lost:\n`;
    const source = before + route(right);
    const result = readScript(source, handle);
    assert.ok(result.faults.length > 0);
    const edges = result.nodes.filter(node => node._tag === "edge");
    assert.equal(edges.length, 2);
    checkRoute(edges[0], first, prefix.length, handle);
    checkRoute(edges[1], right, before.length, handle);
    checkEvent(source, prefix.length + "@mine: ".length, first, handle);
    checkEvent(source, before.length + `@${right.actor}: `.length, right, handle);
  }
});

test("an incomplete event and its refusal use the handle of each request", () => {
  const source = "@mine:";
  for (const handle of [original, revised, moved, { path: moved.path }, original]) {
    const { faults } = readScript(source, handle);
    const result = hint(source, "script", source.length, handle);
    assert.equal(result.expected, "event");
    assert.equal(result.actor, "mine");
    checkRange(result.range, handle, source.length, source.length);
    assert.ok(result.refusal);
    assert.ok(faults.some(fault => fault.code === result.refusal.code &&
      fault.range.start === result.refusal.range.start && fault.range.end === result.refusal.range.end));
    assert.deepEqual(result.refusal.range.source, handle);
  }
});
