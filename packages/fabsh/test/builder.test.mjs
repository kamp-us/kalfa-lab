import assert from "node:assert/strict";
import test from "node:test";
import { read, hint } from "./reader.ts";

const entries = ["prompt", "exec", "script"];
const handle = Object.freeze({ path: "draft.fab", revision: "17" });
const route = "@mine: saved -> @today.heard { id: id }";
const schedule = "schedule --step (land --ticket 7) as nightly";
const literal = 'write --note "🌱 \\"@mine:\\" // #" --url https://example.org/v(2)?a=1&b=2';

function span(range, start, end, origin) {
  assert.deepEqual([range.start, range.end], [start, end]);
  assert.deepEqual(range.source, origin);
}

function bounds(range, length, origin) {
  const { start, end } = range;
  assert.ok(Number.isInteger(start) && Number.isInteger(end));
  assert.ok(0 <= start && start <= end && end <= length);
  assert.deepEqual(range.source, origin);
}

function single(source, entry, origin) {
  const result = read(source, entry, origin);
  assert.deepEqual(result.faults, []);
  assert.equal(result.nodes.length, 1);
  return result.nodes[0];
}

test("every draft prefix can be reconstructed from its contiguous source slices", () => {
  const script = `// @mine:\r\n${literal}\n\t${route}\r# done`;
  for (const origin of [undefined, handle]) {
    for (const [text, entry] of [...entries.map(entry => [route, entry]), [script, "script"]]) {
      for (let end = 0; end <= text.length; end++) {
        const draft = text.slice(0, end);
        const { source, tokens, faults } = read(draft, entry, origin);
        assert.equal(source, draft);
        let offset = 0;
        for (const { raw, range } of tokens) {
          span(range, offset, offset + raw.length, origin);
          assert.equal(raw, draft.slice(offset, range.end));
          offset = range.end;
        }
        assert.equal(offset, end);
        for (const fault of faults) {
          bounds(fault.range, end, origin);
          for (const related of fault.related) bounds(related, end, origin);
        }
        if (origin) {
          const help = hint(draft, entry, end, origin);
          bounds(help.range, end, origin);
          if (help.refusal) bounds(help.refusal.range, end, origin);
        }
      }
    }
  }
});

test("shared forms keep the same syntax across prompt, exec and script", () => {
  for (const source of [route, schedule, literal, "from . use land, try_once"]) {
    const nodes = entries.map(entry => single(source, entry));
    assert.deepEqual(nodes[1], nodes[0]);
    assert.deepEqual(nodes[2], nodes[0]);
  }
});

test("route endpoints and both sides of the explicit mapping retain their own locations", () => {
  for (const [actor, event, dest, input, field, value] of [
    ["mine", "saved", "today", "heard", "id", "id"],
    ["mine", "saved", "today", "heard", "ticket", "note"],
    ["today", "heard", "mine", "saved", "ticket", "note"],
  ]) {
    const left = `@${actor}: ${event}`;
    const right = `@${dest}.${input} { ${field}: ${value} }`;
    const source = `${left} -> ${right}`;
    const edge = single(source, "prompt", handle);
    assert.equal(edge._tag, "edge");
    assert.equal(edge.to._tag, "send");
    span(edge.range, 0, source.length, handle);
    span(edge.from.range, 0, left.length, handle);
    span(edge.to.range, source.indexOf(right), source.length, handle);
    assert.equal(edge.to.map.length, 1);
    const [pair] = edge.to.map;
    for (const [part, name, raw, at] of [
      [edge.from.actor, actor, `@${actor}`, 0],
      [edge.from.event, event, event, left.indexOf(": ") + 2],
      [edge.to.actor, dest, `@${dest}`, source.indexOf(right)],
      [edge.to.input, input, input, source.indexOf(".") + 1],
      [pair.field, field, field, source.indexOf("{ ") + 2],
      [pair.value, value, value, source.lastIndexOf(": ") + 2],
    ]) {
      assert.equal(part.text, name);
      span(part.range, at, at + raw.length, handle);
    }
  }
});

test("a missing event belongs to the addressed actor, with the same refusal at the cursor", () => {
  for (const entry of entries) {
    for (const actor of ["mine", "archive"]) {
      const source = `@${actor}:`;
      const { faults } = read(source, entry, handle);
      assert.equal(faults.length, 1);
      const help = hint(source, entry, source.length, handle);
      assert.equal(help.refusal.code, faults[0].code);
      for (const item of [faults[0], help, help.refusal]) {
        assert.equal(item.expected, "event");
        assert.equal(item.actor, actor);
        span(item.range, source.length, source.length, handle);
      }
    }
  }
});

test("inside a complete event, the cursor picks the whole occurrence, not a matching word", () => {
  const repeated = `// 🌱 saved\r\n@saved: saved -> @today.saved\n${route}`;
  for (const [source, entry, actor, event, start] of [
    ...entries.map(entry => [route, entry, "mine", "saved", route.indexOf("saved")]),
    [route.replace("saved", "reported"), "prompt", "mine", "reported", route.indexOf("saved")],
    [repeated, "script", "saved", "saved", repeated.indexOf(": saved") + 2],
    [repeated, "script", "mine", "saved", repeated.lastIndexOf(": saved") + 2],
  ]) {
    assert.deepEqual(read(source, entry, handle).faults, []);
    for (const inside of [1, event.length - 1]) {
      const help = hint(source, entry, start + inside, handle);
      assert.equal(help.refusal, undefined);
      assert.equal(help.expected, "event");
      assert.equal(help.actor, actor);
      span(help.range, start, start + event.length, handle);
    }
  }
});

test("a grammatical partial import still offers the name in its room", () => {
  for (const [room, name] of [[".", "la"], ["./la", "la"], [".", "try_once"]]) {
    const prefix = `from ${room} use `;
    const source = prefix + name;
    for (const entry of entries) {
      const group = single(source, entry);
      assert.equal(group._tag, "imports");
      assert.equal(group.names[0].text, name);
      const help = hint(source, entry, prefix.length + 1);
      assert.equal(help.refusal, undefined);
      assert.equal(help.expected, "import");
      assert.equal(help.room, room);
      span(help.range, prefix.length, source.length);
    }
  }
});

test("normalization expands the import group in order without losing either name span", () => {
  for (const names of [["land", "try_once"], ["try_once", "land"]]) {
    const source = `from . use ${names.join(", ")}`;
    const { nodes, normalized, faults } = read(source, "script", handle);
    assert.deepEqual(faults, []);
    assert.equal(nodes.length, 1);
    const [group] = nodes;
    assert.equal(group._tag, "imports");
    span(group.range, 0, source.length, handle);
    assert.deepEqual(group.names.map(item => item.text), names);
    assert.equal(normalized.length, names.length);
    for (const [i, name] of names.entries()) {
      const item = normalized[i];
      assert.equal(item._tag, "import");
      assert.equal(item.room.text, ".");
      assert.equal(item.name.text, name);
      span(item.group, 0, source.length, handle);
      const start = source.indexOf(name);
      for (const range of [group.names[i].range, item.range, item.name.range]) {
        span(range, start, start + name.length, handle);
      }
    }
  }
});

test("the same unfinished address in a post or comment is not an event request", () => {
  for (const marker of ["#", "//"]) {
    const source = `${marker} @mine:`;
    const { nodes, faults, tokens } = read(source, "prompt");
    assert.deepEqual(faults, []);
    if (marker === "#") {
      assert.equal(nodes.length, 1);
      assert.equal(nodes[0]._tag, "post");
      assert.ok(nodes[0].text.includes("@mine:"));
    } else {
      assert.deepEqual(nodes, []);
      assert.ok(tokens.some(token => token.kind === "comment"));
    }
    const help = hint(source, "prompt", source.length);
    assert.notEqual(help.expected, "event");
    assert.equal(help.refusal, undefined);
  }
});

test("parentheses nest the ticket under land; quotes keep a step and punctuation literal", () => {
  const start = single(schedule, "exec");
  assert.equal(start._tag, "start");
  assert.equal(start.program.text, "schedule");
  assert.equal(start.alias.text, "nightly");
  assert.equal(start.args.length, 1);
  const [step] = start.args;
  assert.equal(step.name.text, "step");
  assert.equal(step.value._tag, "step");
  const land = step.value.start;
  assert.equal(land.program.text, "land");
  assert.equal(land.alias, undefined);
  assert.equal(land.args.length, 1);
  assert.equal(land.args[0].name.text, "ticket");
  assert.equal(land.args[0].value.text, "7");
  const quoted = single('schedule --step "(land --ticket 7)" as nightly', "exec");
  assert.equal(quoted.args[0].value._tag, "quoted");
  assert.equal(quoted.args[0].value.text, "(land --ticket 7)");
  const { args } = single(literal, "prompt");
  assert.equal(args[0].value._tag, "quoted");
  assert.equal(args[0].value.text, '🌱 "@mine:" // #');
  assert.equal(args[1].value.text, "https://example.org/v(2)?a=1&b=2");
});

test("script recovery retains each neighboring start and points at the incomplete line", () => {
  for (const newline of ["\n", "\r\n"]) {
    const lines = ["notes as mine", "@mine:", "brief as report"];
    const source = lines.join(newline);
    const { nodes, faults } = read(source, "script", handle);
    assert.deepEqual(nodes.map(n => [n._tag, n.program.text, n.alias.text]), [
      ["start", "notes", "mine"], ["start", "brief", "report"],
    ]);
    span(nodes[0].range, 0, lines[0].length, handle);
    span(nodes[1].range, source.indexOf("brief"), source.length, handle);
    const start = source.indexOf("@mine:");
    assert.ok(faults.some(({ range }) => start <= range.start && range.start <= start + lines[1].length));
    for (const fault of faults) bounds(fault.range, source.length, handle);
  }
});
