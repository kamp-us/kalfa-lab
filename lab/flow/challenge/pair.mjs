// Vary one choice without changing the surrounding program or expected verdict.
export const extra = {
  stickyThen: compile => {
    let previous
    return (source, catalog) => {
      const route = compile(source, catalog)
      const key = route.then[1]
      const original = previous
      previous = route
      return original && original.then[1] === key && Object.hasOwn(catalog, original.then[0])
        ? { ...route, then: original.then } : route
    }
  },
  stickyHandlerOperation: compile => {
    const byError = new Map()
    return (source, catalog) => {
      const route = compile(source, catalog)
      const [error, alias, name] = route.onError
      const previous = byError.get(error)
      byError.set(error, name)
      return previous && Object.hasOwn(catalog[alias].operations, previous)
        ? { ...route, onError: [error, alias, previous] } : route
    }
  },
  sharedRoute: compile => {
    const previous = {}
    return (source, catalog) => Object.assign(previous, compile(source, catalog))
  },
  firstErrorClass: compile => {
    const tags = new Map()
    return (source, catalog) => {
      const route = compile(source, catalog)
      const [error, alias, op] = route.onError
      const tag = error.fields._tag.ast.literal
      if (!tags.has(tag)) tags.set(tag, error)
      return { ...route, onError: [tags.get(tag), alias, op] }
    }
  },
}
