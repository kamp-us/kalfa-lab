function changeRead(change) {
  return ({ read, hint }) => ({
    read(source, entry, handle) {
      const result = structuredClone(read(source, entry, handle));
      change(result, entry);
      return result;
    },
    hint,
  });
}

function changeHint(change) {
  return ({ read, hint }) => ({
    read,
    hint(source, entry, cursor, handle) {
      const result = structuredClone(hint(source, entry, cursor, handle));
      change(result, source, cursor);
      return result;
    },
  });
}

export const controls = {
  copy: ({ read, hint }) => ({
    read: (...args) => structuredClone(read(...args)),
    hint: (...args) => structuredClone(hint(...args)),
  }),

  skipGaps: changeRead(result => {
    result.tokens = result.tokens.filter(token => token.kind !== 'gap');
  }),

  elideIdentityMap: changeRead(result => {
    for (const line of [...result.nodes, ...result.normalized]) {
      if (line._tag !== 'edge') continue;
      const pairs = line.to.map;
      if (pairs?.length && pairs.every(pair => pair.field.text === pair.value.text)) {
        delete line.to.map;
      }
    }
  }),

  forgetRefusedActor: changeHint(result => {
    if (result.refusal) delete result.actor;
  }),

  clipEvent: changeHint((result, source, cursor) => {
    const { start, end } = result.range;
    if (result.actor && start < cursor && cursor < end &&
        source.slice(0, start).trimEnd().endsWith(':')) {
      result.range = { ...result.range, end: cursor };
    }
  }),

  forgetLocalRoom: changeHint(result => {
    if (!result.refusal && result.room === '.') delete result.room;
  }),

  splitImportGroup: changeRead(result => {
    for (const line of result.normalized) {
      if (line._tag === 'import') line.group = line.name.range;
    }
  }),

  hoistStepArgs: changeRead(result => {
    for (const line of [...result.nodes, ...result.normalized]) {
      if (line._tag !== 'start' && line._tag !== 'summon') continue;
      const outer = line._tag === 'start' ? line : line.start;
      for (const { value } of outer.args) {
        if (value._tag !== 'step' || !value.start.args.length) continue;
        outer.args = [...outer.args, ...value.start.args];
        value.start.args = [];
      }
    }
  }),

  stopAtFault: changeRead((result, entry) => {
    if (entry !== 'script' || !result.faults.length) return;
    const cutoff = result.faults[0].range.start;
    result.nodes = result.nodes.filter(line => line.range.start < cutoff);
    result.normalized = result.normalized.filter(line => line.range.start < cutoff);
  }),
};
