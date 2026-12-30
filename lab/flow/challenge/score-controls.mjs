// Only copied as controls.mjs for the scorer's own test, never part of the matrix.
const failOn = (match, error) => compile => (source, catalog) => {
  if (match(source)) throw error
  return compile(source, catalog)
}
const valid = source => source.startsWith('on @pr#commented')
const invalid = source => source === ''
export const controls = {
  translated: failOn(valid, new TypeError('crash on valid route')),
  swallowed: failOn(invalid, new RangeError('crash on invalid route')),
  primitive: failOn(invalid, undefined),
  refusal: failOn(valid, new Error('ordinary refusal')),
}
