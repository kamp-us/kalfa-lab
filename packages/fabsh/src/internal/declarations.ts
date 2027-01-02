import type { EventDeclaration, ForwardEvent, ForwardOperation, Operation, Path } from '../AST.ts';
import { Cursor, isName } from './cursor.ts';
import { breaks, call, eventName, eventSource, fields, name } from './expressions.ts';

// These are contextual keywords: `operations as api` starts a Program.
// A grouped operation can put its name on the following line.
export function declaration(cursor: Cursor) {
  if (!cursor.at('operations') && !cursor.at('events')) return;
  if (cursor.at('as', 1) || cursor.at('with', 1) || cursor.flag(1)) return;
  if (cursor.at('events')) return cursor.peek(1).kind === 'word' ? events(cursor) : undefined;
  let i = 1;
  while (cursor.peek(i).kind === 'break') i++;
  if (cursor.peek(i).kind === 'end') return;
  if (i > 1) {
    // A neighboring start can also begin with a word and flags. A grouped
    // signature has only flag names before its opening parenthesis.
    let next = i + 1;
    while (cursor.flag(next) || cursor.peek(next).kind === 'break') next++;
    if (!cursor.at('(', next)) return;
  }
  return operation(cursor);
}

function events(cursor: Cursor): EventDeclaration | ForwardEvent {
  const start = cursor.want('events').range;
  const event = eventName(cursor);
  if (!cursor.at('{')) {
    const offset = cursor.peek().range.start;
    const [binding, source] = eventSource(cursor);
    if (event.final || event.name !== source) cursor.reject('event', 'Expected events name @source#name');
    return { _tag: 'forwardEvent', binding, event: source, offset, range: cursor.span(start) };
  }
  const open = cursor.want('{');
  const keys: string[] = [];
  if (!cursor.at('}')) do {
    const key = cursor.peek().text;
    if (keys.includes(key)) cursor.reject('duplicate-field', `Duplicate event field ${key}`);
    keys.push(name(cursor, 'field'));
  } while (cursor.eat(','));
  cursor.want('}', [open.range]);
  return { _tag: 'eventDeclaration', ...event, fields: keys, range: cursor.span(start) };
}

function operation(cursor: Cursor): Operation | ForwardOperation {
  const start = cursor.want('operations').range;
  breaks(cursor);
  const operation = name(cursor, 'operation');
  if (cursor.peek().text.startsWith('@')) {
    return { _tag: 'forwardOperation', name: operation, call: call(cursor), range: cursor.span(start) };
  }
  if (cursor.lineEnd()) {
    let next = 0;
    while (cursor.peek(next).kind === 'break') next++;
    if (!cursor.flag(next) && !cursor.at('(', next)) {
      cursor.reject('recipient', 'Expected a recipient such as @binding:operation.', { expected: 'actor' });
    }
  }
  const flags: Array<Operation['flags'][number]> = [];
  breaks(cursor);
  while (!cursor.at('(')) {
    const token = cursor.peek();
    if (!cursor.flag() || !isName(token.text.slice(2))) {
      return cursor.reject('input-flags', 'Expected input flags followed by (', { expected: 'argument name' });
    }
    flags.push({ flag: token.text, offset: token.range.start });
    cursor.take({ expected: 'argument name' });
    breaks(cursor);
  }
  // Input names come from flags. The compiler infers their types from the
  // first call, so only subsequent calls may have field mappings.
  const open = cursor.want('(').range;
  breaks(cursor);
  cursor.want('->');
  breaks(cursor, 'actor');
  const first = { maps: [], call: call(cursor) };
  const success: Path[] = [];
  breaks(cursor);
  while (cursor.eat('->')) {
    breaks(cursor, 'actor');
    const maps = [];
    while (cursor.at('{')) {
      maps.push({ fields: fields(cursor, 'operation', true) });
      breaks(cursor);
      cursor.want('->');
      breaks(cursor, 'actor');
    }
    success.push({ maps, call: call(cursor) });
    breaks(cursor);
  }
  cursor.want(')', [open]);
  return { _tag: 'operation', operation, flags, offset: open.start, first, success, range: cursor.span(start) };
}
