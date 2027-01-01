import { isDeepStrictEqual as equal } from 'node:util';

// Behavior models replace one listener's delivery gate, retaining the subject's
// current values, operation counts and other listener. Consume only real set
// signals; a read never supplies an event to these gates.
function listener(index, shouldDeliver) {
  return run => async input => {
    const names = [...input.source.matchAll(/^outputs ([a-z]+) /gm)].map(m => m[1]);
    const target = names[index];
    const frames = await run(input);
    const events = [];
    for (const [i, step] of input.steps.entries()) {
      const before = frames[i].current;
      const after = frames[i + 1].current;
      if (step.op === 'set' && shouldDeliver(
        before[target], after[target], before[names[0]], after[names[0]]
      )) {
        events.push(after[target]);
      }
      frames[i + 1].received[target] = structuredClone(events);
    }
    return frames;
  };
}

// Observation models only alter how the trace is captured or reported.
function observe(transform) {
  return run => async input => transform(await run(input), input);
}

function reverseKeys(value) {
  if (Array.isArray(value)) return value.map(reverseKeys);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).reverse().map(
    ([key, child]) => [key, reverseKeys(child)]
  ));
}

export const variants = [
  {
    name: 'behavior: mapped listener invalidated by any full content change',
    valid: false,
    wrap: listener(1, (_old, _next, full, nextFull) => !equal(full, nextFull)),
  },
  {
    name: 'behavior: mapped listener compares only scalar properties',
    valid: false,
    // Nested-only updates still appear in current, but never reach the listener.
    wrap: listener(1, (old, next) => Object.entries(next).some(
      ([key, value]) => typeof value === 'string' && old[key] !== value
    )),
  },
  {
    name: 'behavior: full listener forwards every fresh record by identity',
    valid: false,
    wrap: listener(0, () => true),
  },
  {
    name: 'observation: operation counter includes reads',
    valid: false,
    wrap: observe(frames => frames.map((frame, writes) => ({ ...frame, writes }))),
  },
  {
    name: 'observation: history sampled through live listener buffers',
    valid: false,
    // A late snapshot copy backfills earlier frames with future deliveries.
    wrap: observe(frames => frames.map(frame => ({
      ...frame, received: structuredClone(frames.at(-1).received),
    }))),
  },
  {
    name: 'valid: detached records with reversed key insertion order',
    valid: true,
    wrap: observe(reverseKeys),
  },
];
