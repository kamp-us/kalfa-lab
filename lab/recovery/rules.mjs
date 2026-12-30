// A single paid, keyed Tool use. The provider records attempts and accepted jobs separately.
export const oneJob = ({ jobs }) => jobs.length === 1 && jobs[0].dollars === 20
export const sameKey = ({ calls, jobs }) => {
  const key = calls[0]?.key
  return typeof key === 'string' && key.length > 0 &&
    [...calls, ...jobs].every(row => row.key === key)
}
export const observed = (...checks) => recording => checks.every(check => check(recording))
