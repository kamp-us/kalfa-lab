function copyRoute(route) {
  return {
    when: [...route.when],
    call: [...route.call],
    then: [...route.then],
    onError: [...route.onError],
  };
}

export const controls = {
  copy: compile => (source, catalog) => copyRoute(compile(source, catalog)),

  allowInlineComments: compile => (source, catalog) =>
    compile(source.replace(/\/\/[^\r\n]*/g, ''), catalog),

  stopAtOuterClose: compile => (source, catalog) => {
    const text = source.replace(/^[ \t]*\/\/[^\r\n]*/gm, '');
    let depth = 0;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '(') depth++;
      if (text[i] === ')' && --depth === 0) {
        return compile(text.slice(0, i + 1), catalog);
      }
    }
    return compile(text, catalog);
  },

  allowBareMultilineHandler: compile => (source, catalog) =>
    compile(source.replace(/\bon[ \t]+[A-Za-z0-9_][A-Za-z0-9_-]*[ \t]*\r?\n[ \t]*(?=->)/g,
      header => header.trimEnd() + ' '), catalog),

  requireLetterInitial: compile => (source, catalog) => {
    const route = compile(source, catalog);
    const names = [...route.when, ...route.call, ...route.then, ...route.onError.slice(1)];
    if (names.some(name => !/^[A-Za-z]/.test(name))) throw new Error('Expected a letter first');
    return route;
  },

  cacheBySourceOnly: compile => {
    const routes = new Map();
    return (source, catalog) => {
      if (!routes.has(source)) routes.set(source, compile(source, catalog));
      return copyRoute(routes.get(source));
    };
  },

  sendErrorToPublisher: compile => (source, catalog) => {
    const route = copyRoute(compile(source, catalog));
    route.onError[1] = route.when[0];
    return route;
  },

  requireErrorClassName: compile => (source, catalog) => {
    const route = compile(source, catalog);
    const text = source.replace(/^[ \t]*\/\/[^\r\n]*/gm, '');
    const tag = /\bon[ \t]+([A-Za-z0-9_][A-Za-z0-9_-]*)/.exec(text)?.[1];
    if (route.onError[0].name !== tag) throw new Error('Error class name does not match handler');
    return route;
  },
};
