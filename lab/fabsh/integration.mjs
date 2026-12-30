function copy(api) {
  return {
    read: (...args) => api.read(...args),
    hint: (...args) => api.hint(...args),
  };
}

function mapEdges(result, transform) {
  const out = { ...result };
  for (const key of ['nodes', 'normalized']) {
    if (Array.isArray(result?.[key])) {
      out[key] = result[key].flatMap(line => line?._tag === 'edge' ? transform(line) : line);
    }
  }
  return out;
}

export const controls = {
  copy,

  stopAtFault(api) {
    return {
      ...copy(api),
      read(...args) {
        const result = api.read(...args);
        const offset = result?.faults?.[0]?.range?.start;
        if (args[1] !== 'script' || !Number.isInteger(offset)) return result;
        return mapEdges(result, edge => edge.range?.start > offset ? [] : edge);
      },
    };
  },

  identityMapping(api) {
    return {
      ...copy(api),
      read(...args) {
        const result = api.read(...args);
        if (!result) return result;
        return mapEdges(result, edge => {
          if (!Array.isArray(edge.to?.map)) return edge;
          const map = edge.to.map.map(pair => {
            if (typeof pair?.field?.text !== 'string' || typeof pair.value?.text !== 'string') return pair;
            return { ...pair, value: { ...pair.value, text: pair.field.text } };
          });
          return { ...edge, to: { ...edge.to, map } };
        });
      },
    };
  },

  firstOccurrence(api) {
    return {
      ...copy(api),
      hint(...args) {
        const result = api.hint(...args);
        const [source, , cursor] = args;
        const range = result?.range;
        if (typeof source !== 'string' || typeof result?.actor !== 'string' ||
            !Number.isInteger(range?.start) || !Number.isInteger(range.end) ||
            !(range.start < cursor && cursor < range.end)) return result;
        const name = source.slice(range.start, range.end);
        const start = source.indexOf(name);
        if (!name || start === range.start) return result;
        return { ...result, range: { ...range, start, end: start + name.length } };
      },
    };
  },

  staleRevision(api) {
    let last;
    return {
      ...copy(api),
      read(...args) {
        const [source, entry, handle] = args;
        if (typeof handle?.path !== 'string') return api.read(...args);
        if (last && last.source === source && last.entry === entry && last.path === handle.path) {
          return last.result;
        }
        const result = api.read(...args);
        last = { source, entry, path: handle.path, result };
        return result;
      },
    };
  },
};
