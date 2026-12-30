import { hint, read } from '@kalfa/fabsh';
import type { Entry, Fault, Hint, Line, Range, Reading, SourceHandle } from '@kalfa/fabsh';

const source = '@mine: saved -> @today.heard { id: id }';
const handle: SourceHandle = { path: 'routes.fab', revision: '1' };

function location(range: Range): string {
  return `${range.source?.path}:${range.source?.revision}:${range.start}-${range.end}`;
}

function diagnostic(fault: Fault): string {
  return `${location(fault.range)} ${fault.code}: ${fault.explanation}`;
}

function route(line: Line): string | undefined {
  if (line._tag !== 'edge' || line.to._tag !== 'send') return undefined;
  const { from, to } = line;
  const fields = to.map?.map(({ field, value }) => `${field.text}: ${value.text}`);
  return `${from.actor.text}:${from.event.text} -> ${to.actor.text}.${to.input.text} ${fields}`;
}

export function inspect(entry: Entry = 'script') {
  const result: Reading = read(source, entry, handle);
  const suggestion: Hint = hint(source, entry, source.indexOf('saved') + 1, handle);
  return {
    routes: result.nodes.map(route),
    faults: result.faults.map(diagnostic),
    event: suggestion.expected,
    actor: suggestion.actor,
    where: location(suggestion.range),
    refusal: suggestion.refusal && diagnostic(suggestion.refusal),
  };
}

export const example = inspect();
export const prompt: Reading = read('@mine:', 'prompt');
export const completion: Hint = hint('@mine:', 'exec', 6);
