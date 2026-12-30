import { hint, read } from "@kalfa/fabsh";
import type { Entry, Fault, Hint, Line, Range, Reading, SourceHandle } from "@kalfa/fabsh";

const source = "@mine: saved -> @today.heard { id: id }";
const handle: SourceHandle = { path: "notes.fabsh", revision: "1" };
const entry: Entry = "script";
const result: Reading = read(source, entry, handle);
const atEvent: Hint = hint(source, entry, source.indexOf("saved") + 1, handle);

function location(range: Range): string {
  const origin: SourceHandle | undefined = range.source;
  return `${origin?.path}:${origin?.revision}:${range.start}-${range.end}`;
}

function diagnostic(fault: Fault): string {
  return `${location(fault.range)}: ${fault.code} ${fault.explanation}`;
}

function describe(line: Line): string {
  if (line._tag === "edge" && line.to._tag === "send") {
    const fields = line.to.map?.map(({ field, value }) => `${field.text}: ${value.text}`);
    return `${line.from.actor.text}: ${line.from.event.text} -> ${line.to.input.text} ${fields}`;
  }
  return location(line.range);
}

result.nodes.map(describe);
result.faults.map(diagnostic);
if (atEvent.refusal) diagnostic(atEvent.refusal);
location(atEvent.range);
read(source, "exec");
hint(source, "prompt", 0, { path: handle.path });
