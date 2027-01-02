import type { Endpoint, ForwardOperation, Handler, Mapping, Question, Refusal, Route } from '../AST.ts';
import type { Range } from '../Source.ts';
import { Cursor, Refused } from './cursor.ts';
import { breaks, call, eventName, eventSource, fields, name } from './expressions.ts';
import { fault } from './location.ts';

/** `on @actor#event` introduces either a question or an immediate route.
 * Only a grouped route can own an `on Error` branch. A following `on @...`
 * belongs to the next statement, even when the author forgot a close.
 */
export function handler(cursor: Cursor, start: Range, exposed?: ForwardOperation): Handler | Question {
  const when = eventSource(cursor);
  const open = cursor.eat('(')?.range;
  if (!open && cursor.peek().kind === 'break') {
    cursor.reject('group', 'Use parentheses around a multiline handler', { expected: '(' });
  }
  try {
    return body(cursor, { when, start, open, exposed });
  } catch (error) {
    if (open && error instanceof Refused) recoverHandler(cursor, open);
    throw error;
  }
}

// Discard the broken group, not the next statement. Count nested refusal
// groups too. A missing close must not swallow another start or handler.
function recoverHandler(cursor: Cursor, open: Range) {
  let depth = 0;
  for (let i = -1; ; i--) {
    const token = cursor.peek(i);
    if (token.kind === 'end' || token.range.start < open.start) break;
    if (cursor.at('(', i)) depth++;
    if (cursor.at(')', i)) depth--;
  }
  while (depth > 0 && cursor.peek().kind !== 'end') {
    const token = cursor.peek();
    if (cursor.peek(-1).kind === 'break' && token.kind === 'word') {
      if (!continuesHandler(cursor)) return;
    }
    if (cursor.at('(')) depth++;
    if (cursor.at(')')) depth--;
    cursor.take();
  }
}

function continuesHandler(cursor: Cursor) {
  const { text } = cursor.peek();
  if (cursor.at('on')) return !cursor.peek(1).text.startsWith('@') &&
    cursor.peek(1).kind === 'word' && (cursor.at('->', 2) || cursor.at('(', 2));
  if (text.startsWith('@')) return cursor.at(':', 1) && !cursor.at('->', 3);
  if (cursor.at(':', 1)) return true; // next field in a multiline map
  if (cursor.at('as', 1)) return false;
  return /^[.$#]/u.test(text);
}

function body(cursor: Cursor, context: Context): Handler | Question {
  const { open, start, when } = context;
  if (open) breaks(cursor);
  if (cursor.at('->')) {
    let ahead = 1;
    while (cursor.peek(ahead).kind === 'break') ahead++;
    if (cursor.at('?', ahead)) return question(cursor, context, cursor.peek(ahead).range);
  }
  const first = route(cursor, context, open ? 'group' : 'line');
  const success: Route[] = [];
  if (open) breaks(cursor);
  while (cursor.at('->') || cursor.peek().text.startsWith('$')) {
    success.push(route(cursor, context, open ? 'group' : 'line'));
    if (open) breaks(cursor);
  }
  if (cursor.at('as')) cursor.reject('binding',
    'Unexpected as after a call. To name its reply, put $name before the next -> on the success path.',
    { hint: 'A refused call has no successful reply to name.' });
  const refusal = open && errorHandler(cursor, context);
  if (open) cursor.want(')', [open]);
  return { _tag: 'handler', when, first, success, ...(refusal && { refusal }), range: cursor.span(start) };
}

type Context = {
  when: Endpoint;
  start: Range;
  open: Range | undefined;
  exposed: ForwardOperation | undefined;
};

function invalidQuestion({ when, exposed }: Context, range: Range): never {
  const target = exposed?.call.target.join(':') ?? 'recipient:operation';
  throw new Refused(fault('invalid-question', 'A question must be the only action in its handler.', range, {
    hint: `Replace the handler with on @${when.join('#')} -> ? -> @${target}`,
  }));
}

function question(cursor: Cursor, context: Context, mark: Range): Question {
  const { start, when, open } = context;
  cursor.want('->');
  if (open) breaks(cursor);
  if (!cursor.eat('?')) invalidQuestion(context, mark);
  if (open) breaks(cursor);
  if (!cursor.eat('->')) invalidQuestion(context, mark);
  if (open) breaks(cursor, 'actor');
  if (!cursor.lineEnd() && !cursor.at(')') && !cursor.peek().text.startsWith('@')) invalidQuestion(context, mark);
  const destination = call(cursor);
  if (open) {
    breaks(cursor);
    if (cursor.at('->') || (cursor.at('on') && !cursor.peek(1).text.startsWith('@'))) invalidQuestion(context, mark);
    cursor.want(')', [open]);
  }
  if (!cursor.lineEnd()) invalidQuestion(context, mark);
  return { _tag: 'question', when, call: destination, offset: mark.start, range: cursor.span(start) };
}

function errorHandler(cursor: Cursor, context: Context): Refusal | undefined {
  if (!cursor.at('on') || cursor.peek(1).text.startsWith('@') || cursor.at('as', 1)) return;
  const errorHandler = cursor.take().range.start;
  const tag = cursor.name('', { expected: 'error tag' }).text;
  const inner = cursor.eat('(');
  if (inner) breaks(cursor);
  const failure = route(cursor, context, inner ? 'group' : 'single-call');
  if (!('call' in failure)) return cursor.reject('refusal', 'Expected a call on the refusal path');
  if (inner) {
    breaks(cursor);
    cursor.want(')', [inner.range]);
  }
  breaks(cursor);
  return { errorHandler, tag, failure };
}

function route(cursor: Cursor, context: Context, mode: 'group' | 'line' | 'single-call'): Route {
  const maps: Mapping[] = [];
  const space = () => { if (mode === 'group') breaks(cursor); };
  for (;;) {
    const offset = cursor.peek().range.start;
    const capture = cursor.peek().text.startsWith('$')
      ? { binding: { alias: name(cursor, 'binding', '$'), offset } } : {};
    space();
    cursor.want('->');
    if (mode === 'group') breaks(cursor, 'actor');
    if (cursor.at('?')) invalidQuestion(context, cursor.peek().range);
    if (mode !== 'single-call' && cursor.at('{')) {
      maps.push({ ...capture, fields: fields(cursor, 'handler', mode === 'group') });
      space();
      continue;
    }
    if (cursor.peek().text.startsWith('#')) {
      if (capture.binding) cursor.reject('binding', `Unused name $${capture.binding.alias}`);
      const emit = eventName(cursor, '#');
      space();
      if (cursor.at('->') || cursor.peek().text.startsWith('$')) cursor.reject('event', 'An event ends this chain');
      return { maps, emit };
    }
    return { maps, call: { ...capture, ...call(cursor) } };
  }
}
