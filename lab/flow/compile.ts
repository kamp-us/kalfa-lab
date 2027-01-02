import { parseRoute, twoCallRoute, type AST } from '@kalfa/fabsh'
import { check, errorTag, operation, type Catalog, type Route } from './flow.ts'

export function compile(source: string | AST.Handler, catalog: Catalog): Route {
  const { when, call, then, onError: [tag, alias, name] } = typeof source === 'string'
    ? parseRoute(source) : twoCallRoute(source)
  const { error } = operation(catalog, call)
  if (errorTag(error) !== tag) throw new Error(`Call must declare the tagged error ${tag}`)
  const route: Route = { when, call, then, onError: [error, alias, name] }
  check(route, catalog)
  return route
}
