import { hint, read } from '@kalfa/fabsh';
import type { Entry, Fault, Hint, Line, Range, Reading, SourceHandle } from '@kalfa/fabsh';

type Check<T extends true> = T;
type Same<A, B> = 0 extends (1 & A) | (1 & B) ? false : [A, B] extends [B, A] ? true : false;
export type Installed = [
  Check<Same<Entry, 'prompt' | 'exec' | 'script'>>,
  Check<Same<SourceHandle, { path: string; revision?: string }>>,
  Check<Same<ReturnType<typeof read>, Reading>>,
  Check<Same<ReturnType<typeof hint>, Hint>>,
  Check<Same<Parameters<typeof hint>[1], Entry>>,
  Check<Same<Reading['nodes'][number], Line>>,
  Check<Same<Reading['faults'][number], Fault>>,
  Check<Same<Hint['range'], Range>>,
  Check<Same<Hint['refusal'], Fault | undefined>>,
  Check<Same<Range['source'], SourceHandle | undefined>>,
  Check<Same<Range['start'], number>>,
  Check<Same<Extract<Line, { _tag: 'edge' }>['from']['event']['text'], string>>,
];

export function checkInputs(source: string, entry: Entry) {
  const pathOnly = { path: 'draft.fab' };
  read(source, entry, pathOnly);
  hint(source, entry, 0, pathOnly);
  // @ts-expect-error unknown entry
  read(source, 'file');
  // @ts-expect-error a handle needs a path
  read(source, entry, { revision: '1' });
  // @ts-expect-error the cursor is required
  hint(source, entry);
  // @ts-expect-error offsets are numbers
  hint(source, entry, '0');
  // @ts-expect-error revisions are strings
  hint(source, entry, 0, { path: 'draft.fab', revision: 1 });
}
