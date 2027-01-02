import type { Call, Endpoint, EventName, Field } from '../AST.ts';
import type { Token } from '../Source.ts';
import { Cursor, isName, Refused } from './cursor.ts';
import { fault } from './location.ts';

const simple = (name: string) => /^[A-Za-z][A-Za-z0-9_]*$/u.test(name);

export function breaks(cursor: Cursor, expected?: string) {
  while (cursor.peek().kind === 'break') cursor.take(expected ? { expected } : {});
}

export function name(cursor: Cursor, expected: string, prefix = '') {
  const token = cursor.peek();
  const value = token.text.slice(prefix.length);
  if (token.kind !== 'word' || !token.text.startsWith(prefix) || !simple(value)) {
    return cursor.reject('name', `Expected ${expected}`, { expected });
  }
  cursor.take({ expected });
  return value;
}

export function eventSource(cursor: Cursor): Endpoint {
  const token = cursor.peek();
  const [owner, event, extra] = token.text.split('#');
  const actor = owner?.startsWith('@') ? owner.slice(1) : '';
  if (token.kind !== 'word' || !isName(actor) || event === undefined) {
    return cursor.reject('event', 'Expected @binding#event', { expected: 'event', ...(isName(actor) && { actor }) });
  }
  // The scanner keeps @owner#event together. Replacing the event must not
  // remove the instance or '#', even if the event hasn't been typed yet.
  const range = cursor.range(token.range.start + actor.length + 2, token.range.end);
  const slot = { expected: 'event', actor };
  if (!isName(event) || extra !== undefined) {
    cursor.offer(slot, range);
    throw new Refused(fault('event', 'Expected @binding#event', range, slot));
  }
  cursor.take(slot, range);
  return [actor, event];
}

export function eventName(cursor: Cursor, prefix = ''): EventName {
  const { range } = cursor.peek();
  const { text: value } = cursor.name(prefix, { expected: 'event' });
  if (cursor.at('!') && range.end !== cursor.peek().range.start) {
    cursor.reject('gap', 'Attach ! to the event name');
  }
  return { name: value, final: !!cursor.eat('!'), offset: range.start };
}

export function call(cursor: Cursor): Call {
  const actor = cursor.name('@', { expected: 'actor' });
  const colon = cursor.want(':');
  const op = cursor.peek();
  if (actor.range.end !== colon.range.start || (!cursor.lineEnd() && colon.range.end !== op.range.start)) {
    cursor.reject('gap', 'Expected @binding:operation without spaces');
  }
  const operation = cursor.name('', { expected: 'operation', actor: actor.text });
  return { target: [actor.text, operation.text], offset: actor.range.start };
}

type Context = 'handler' | 'operation' | 'selector';
function field(cursor: Cursor, context: Context, grouped: boolean): Field {
  const valid = context === 'operation' ? isName : simple;
  const key = cursor.peek();
  if (key.kind !== 'word' || !valid(key.text)) {
    cursor.reject('name', `Invalid name ${key.text}`, { expected: 'field' });
  }
  cursor.take({ expected: 'field' });
  if (grouped) breaks(cursor);
  cursor.want(':');
  if (grouped) breaks(cursor);
  const { kind, text, range } = cursor.peek();
  const offset = range.start;
  const [owner, field, extra] = text.split('.');
  const expected = 'field read';
  if (kind !== 'word') cursor.reject('field', 'Expected a field read', { expected });
  if (context !== 'selector' && field === undefined && text.startsWith('$') && isName(text.slice(1))) {
    cursor.take({ expected });
    return { name: key.text, argument: true, field: text.slice(1), offset };
  }
  const validOwner = !owner || (owner.startsWith('@') && isName(owner.slice(1))) ||
    (owner.startsWith('$') && simple(owner.slice(1)));
  if (!field || !valid(field) || extra !== undefined || !validOwner) {
    return cursor.reject('field', `Invalid field read ${text}`, { expected });
  }
  cursor.take({ expected });
  const read = { name: key.text, field, offset };
  if (!owner) return read;
  if (owner.startsWith('@')) return { ...read, outputBinding: owner.slice(1) };
  return { ...read, alias: owner.slice(1) };
}

export function fields(cursor: Cursor, context: Context, grouped: boolean) {
  const open = cursor.want('{');
  const result: Field[] = [];
  do {
    if (grouped) breaks(cursor);
    result.push(field(cursor, context, grouped));
    if (grouped) breaks(cursor);
  } while (cursor.eat(','));
  cursor.want('}', [open.range]);
  return result;
}

// The selector study supplies its own outer declaration. Parse only its
// mapping, not the handler-only $argument form, at the original offsets.
export function readSelection(tokens: readonly Token[]): readonly Field[] {
  const cursor = new Cursor(tokens, tokens.at(-1)?.range.end ?? 0, tokens[0]?.range.source);
  try {
    breaks(cursor);
    const selected = fields(cursor, 'selector', true);
    breaks(cursor);
    if (cursor.peek().kind !== 'end') cursor.reject('trailing-text', 'Unexpected trailing tokens');
    return selected;
  } catch (error) {
    if (!(error instanceof Refused)) throw error;
    throw new Error(error.fault.explanation, { cause: error.fault });
  }
}
