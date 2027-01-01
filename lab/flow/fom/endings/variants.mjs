#!/usr/bin/env node
// Behavioral variants change the commands reaching the real run. Trace variants
// model observable storage/handler defects, not changes to the real processes.
const isFinal = source => /^events received!\s*\{/m.test(source);

function commands(name, rewrite) {
  return {
    name: `behavioral: ${name}`, valid: false,
    wrap: run => async ({source, steps}) => {
      const transform = rewrite(isFinal(source));
      return run({source, steps: steps.map(transform)});
    }
  };
}

function trace(name, observer) {
  return {
    name: `trace: ${name}`, valid: false,
    wrap: run => async ({source, steps}) => {
      const observe = observer(isFinal(source));
      const snapshots = await run({source, steps});
      return snapshots.map((snapshot, i) => observe(structuredClone(snapshot), steps[i]));
    }
  };
}

function replayFault(cut) {
  const lost = cut === 'saved';
  return trace(lost ? 'saved notification lost on reopen' : 'Audit repeats unconfirmed commit', () => {
    const affected = new Set();
    let pending;
    return (snapshot, step) => {
      if (step.cut === cut) pending = step.id ?? step.first;
      if (step.op === 'restart' && pending !== undefined) {
        affected.add(pending);
        pending = undefined;
      }
      snapshot.audit = snapshot.audit.flatMap(event => {
        if (!affected.has(event.data.commentId)) return [event];
        return lost ? [] : [event, structuredClone(event)];
      });
      return snapshot;
    };
  });
}

export const variants = [
  commands('ordinary listener unregisters after one chain', final => {
    let consumed = false;
    return step => {
      if (final || step.op !== 'comment') return step;
      if (consumed) return {op: 'inspect'};
      consumed = true;
      return step;
    };
  }),
  trace('final guard runs after handler entry', final => {
    const late = [];
    let ended = false;
    return (snapshot, step) => {
      if (ended && step.op === 'comment') late.push(step.id);
      if (final && snapshot.ending !== null) ended = true;
      snapshot.handled.push(...late);
      return snapshot;
    };
  }),
  commands('competing endings prefer offer order over save order', () => step =>
    step.op === 'race' ? {...step, first: step.second, second: step.first} : step),
  replayFault('saved'),
  replayFault('audited'),
  commands('parent stops with final child', final => {
    let stopped = false;
    return step => {
      if (final && (step.op === 'comment' || step.op === 'race')) stopped = true;
      return stopped && step.op === 'parent' ? {op: 'inspect'} : step;
    };
  }),
  {
    name: 'harmless: reorder snapshot keys', valid: true,
    wrap: run => async input => (await run(input)).map(snapshot =>
      Object.fromEntries(Object.entries(snapshot).reverse()))
  }
];
